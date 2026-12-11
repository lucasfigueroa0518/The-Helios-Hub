#!/usr/bin/env bash
# Applies a release's schema changes to production, all or nothing (planning/Shipping/2026-12-10-ship-playbook.md §6).
#
#   scripts/ship/apply_release_schema.sh <base-ref>            dry run: apply inside a transaction, roll back, report
#   scripts/ship/apply_release_schema.sh <base-ref> --apply    the same, then commit it
#
# <base-ref> is the main the release was built on (what production runs now), e.g. origin/main before the merge.
# It applies every db/*.sql file the release changed or added since <base-ref>, in one transaction, and refuses to
# commit when a restated CHECK would drop a value the live database allows (a narrowing). Every file is the
# repo's idempotent schema file, re-run as the per-schema apply scripts do. Run from the release worktree, which
# holds .env.local (DIRECT_DATABASE_URL, the session connection, not the transaction pooler).
set -euo pipefail

BASE="${1:?usage: apply_release_schema.sh <base-ref> [--apply]}"
APPLY="${2:-}"
cd "$(git rev-parse --show-toplevel)"
[[ -f .env.local ]] || { echo "no .env.local here"; exit 1; }
URL="$(grep -E '^DIRECT_DATABASE_URL=' .env.local | head -1 | cut -d= -f2-)"
[[ -n "$URL" ]] || { echo "DIRECT_DATABASE_URL is not set in .env.local"; exit 1; }
export PGSSLMODE="${PGSSLMODE:-require}"

# Known files first, in dependency order; any other changed db file after them, by name.
ORDER=(db/comments_schema.sql db/social_hub_schema.sql db/revisions_schema.sql db/revisions_idea_swap.sql
       db/media_library_schema.sql db/settings_standard_states.sql db/wild_card_schema.sql)
CHANGED=()
while IFS= read -r f; do [[ -n "$f" ]] && CHANGED+=("$f"); done < <(git diff --name-only --diff-filter=AM "$BASE" HEAD -- 'db/*.sql' | sort)
[[ ${#CHANGED[@]} -gt 0 ]] || { echo "no schema changes since $BASE"; exit 0; }
FILES=()
for f in "${ORDER[@]}"; do printf '%s\n' "${CHANGED[@]}" | grep -qx "$f" && FILES+=("$f"); done
for f in "${CHANGED[@]}"; do { [[ ${#FILES[@]} -gt 0 ]] && printf '%s\n' "${FILES[@]}" | grep -qx "$f"; } || FILES+=("$f"); done
[[ ${#FILES[@]} -gt 0 ]] || { echo "no schema changes since $BASE"; exit 0; }
echo "Schema files changed since $BASE, in apply order:"; printf '  %s\n' "${FILES[@]}"

OUT="$(mktemp -d)"
SNAP="SELECT n.nspname || '.' || c.conname, pg_get_constraintdef(c.oid) FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace WHERE c.contype = 'c' AND n.nspname NOT IN ('pg_catalog','information_schema')
      ORDER BY 1"
psql "$URL" -X -A -F $'\t' -t -c "BEGIN READ ONLY; $SNAP; ROLLBACK;" | grep -v -E '^(BEGIN|ROLLBACK)$' > "$OUT/before.tsv"

# One script: every file, then the after-snapshot, inside one transaction that ends in ROLLBACK (dry run) or COMMIT.
build() {
  {
    echo '\set ON_ERROR_STOP on'
    echo 'BEGIN;'
    # A file's own top-level BEGIN;/COMMIT; would end the release's one transaction early (2026-12-11 it committed a
    # dry run), so each file runs from a copy with those lines commented out. PL/pgSQL BEGIN/END blocks are untouched.
    for f in "${FILES[@]}"; do
      local copy="$OUT/$(echo "$f" | tr '/' '_')"
      sed -E 's/^[[:space:]]*(BEGIN|COMMIT|ROLLBACK|END|START TRANSACTION)[[:space:]]*;[[:space:]]*$/-- (release transaction) &/I' "$f" > "$copy"
      echo "\\echo == $f"; echo "\\i $copy"
    done
    echo "\\o $OUT/after.tsv"
    echo '\pset format unaligned'
    echo '\pset tuples_only on'
    echo "\\pset fieldsep '\t'"
    echo "$SNAP;"
    echo '\o'
    echo "$1;"
  } > "$OUT/run.sql"
}

narrowing() {
  # A CHECK whose new definition lacks a quoted value its old one had would refuse data or code the live system uses.
  python3 - "$OUT/before.tsv" "$OUT/after.tsv" <<'PY'
import re, sys
def load(p):
    d = {}
    for line in open(p):
        if '\t' in line:
            k, v = line.rstrip('\n').split('\t', 1)
            d[k] = v
    return d
before, after = load(sys.argv[1]), load(sys.argv[2])
bad = []
for k, old in before.items():
    new = after.get(k)
    if new is None:
        bad.append(f'{k}: dropped')
        continue
    lost = set(re.findall(r"'([^']*)'", old)) - set(re.findall(r"'([^']*)'", new))
    if lost:
        bad.append(f'{k}: loses {sorted(lost)}')
changed = [k for k in after if before.get(k) != after[k]]
print(f'{len(changed)} CHECK constraint(s) added or changed: ' + (', '.join(changed) or 'none'))
for b in bad:
    print('NARROWING ' + b)
sys.exit(1 if bad else 0)
PY
}

build ROLLBACK
echo "Dry run (rolled back):"
psql "$URL" -X -q -f "$OUT/run.sql" | grep -E '^==|ERROR' || true
narrowing || { echo "Refused: a restated CHECK drops a live value. Fix the schema file to list it, then re-run."; exit 1; }
echo "Dry run clean."

if [[ "$APPLY" == "--apply" ]]; then
  build COMMIT
  psql "$URL" -X -q -f "$OUT/run.sql" | grep -E '^==|ERROR' || true
  narrowing >/dev/null || true
  echo "Applied and committed: ${#FILES[@]} file(s). Before/after snapshots in $OUT."
else
  echo "Nothing committed. Re-run with --apply."
fi
