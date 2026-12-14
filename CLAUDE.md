# CLAUDE.md — read every session, obey without exception

Project: **The Helios Hub** — umbrella app for Helios Outreach Hub (`/hub`), Project Dashboards, and Trello. Outreach planning lives in
`planning/` (start at `planning/README.md`, then `planning/11-execution-checklist.md`).

## 🔴 TWO HARD RULES (permanent — these override convenience, speed, or any spec)

### Rule 1 — Human-led live enrichment; ~$1.50 autonomous spend ceiling
Automated tests and agent-driven development runs may NOT call the live Claude API or
`web_search`. Real model behavior is tested only when a human clicks **Enrich** in the
built app. That click authorizes the full live enrichment waterfall for only the newly
uploaded entries in that run; it does not authorize database sweeps, agent-started runs,
or unrelated batches.

You may NOT incur more than **~$1.50 USD** in Claude API + tool costs (input/output
tokens **plus** `web_search` per-search fees) in autonomous work **without the user's
direct, in-the-moment go-ahead.**
- Before ANY action that could plausibly exceed that — above all the web-research
  fan-out in milestone M6 / `planning/09-web-enrichment-spec.md` — **STOP and ask**,
  with a short cost estimate (how many companies × searches, roughly how many dollars).
- Acceptance-test fixtures must be **tiny** (1–2 items), never a full batch, so testing
  stays far under the ceiling.
- Never kick off a real end-to-end enrichment run yourself. A human-triggered app run is
  the approval boundary. When in doubt, keep tests stubbed and ask.

### Rule 2 — Enrich ONLY new, user-uploaded entries. NEVER sweep the database.
The engine's entire job is to enrich the **new things a user uploads**. It must NEVER
proactively enrich, backfill, batch-process, or "seed" anything already in the local
database — not `contacts`, not `accounts`, not `companies`, not `opportunities`, nothing.
- The local database is a **LOOKUP source only** (local-first: we check it to reuse data
  we already have and thereby AVOID paying for web enrichment).
- If an uploaded entry happens to match something already in the DB, reuse that record
  **on a per-case basis** for that one uploaded item. That is the only time DB data is
  "touched" by enrichment — reactively, one record at a time, never as a sweep.
- There is no job, script, or milestone that iterates the DB to enrich it. If you ever
  find yourself writing a loop over all contacts/companies to enrich them, STOP — that is
  forbidden and would be an expensive mistake.

### Prompt caching (standing cost rule)
Whenever we call the Claude Messages API, **use prompt caching**. A new or
changed `messages.create` that sends a stable prefix (system instructions,
skills, positioning, tool/report schemas, catalogs) without `cache_control`
is a defect. Put static content first (tools → system → messages), mark the
last identical block, keep the tools array stable across turns, and never
put the only breakpoint on a per-request suffix (lead payload, timestamp,
image, PDF). Top-level automatic caching marks that last block, so use it
only for a growing conversation. A one-shot call keeps the breakpoint on the
stable prefix. Helpers: `lib/anthropic-cache.ts`. Full guide:
`docs/prompt-caching.md` (official API:
https://platform.claude.com/docs/en/build-with-claude/prompt-caching).
Exception: revision agent and checker calls (`lib/revisions/`) use no caching (Tommy, 2026-12-13: quick runs).

### Read-only DB checks (standing rule, 2026-10-14)
Never run a session-level `SET` (e.g. `set default_transaction_read_only=on`)
through `DATABASE_URL`. It is Supabase's transaction-mode pooler (port 6543):
the setting sticks to a shared server connection, and the workers that get it
next fail every write ("cannot execute UPDATE in a read-only transaction"),
for hours. Wrap the check in one read-only transaction instead:
`psql "$DATABASE_URL" -X -c "BEGIN READ ONLY; SELECT …; ROLLBACK;"`.

## Testing
Automated tests are **light and never call the live Claude API or `web_search`**
— test pure functions + SQL + plumbing offline, stubbing the model with canned
tool responses where a step would call it (11 §Testing philosophy). Real model
behavior (vision accuracy, research results) is verified by the **user manually
running the built product**, not by automated tests or agent interpretation. Agents may
report objective telemetry and failures, but must not launch live runs or treat their own
qualitative reading of research output as acceptance.

## How to work here
- **Three Helios brands; pick by who sees it (`BRAND.md`).** Client-facing work (website, decks, ads, client
  documents) is classic Helios (Roboto, core colours only; `helios-design-system` skill). Hub screens are the hub
  brand (`brand/`). Posts the hub makes use their look notes (`*.look.ts`), which start from classic Helios. Never
  mix them.
- **Hub UI = the design system.** Any hub screen you build or change uses only `components/ui`
  parts and `brand/` tokens: read `brand/style.md` first, and see every part on `/design`. No raw
  colours, sizes or shadows. Moving a page over only subtracts: no new UX without Lucas's yes.
  Add the file to `brand/guarded.txt` in the same change (`tests/brand-guard.test.ts` enforces it),
  and take before/after shots with `npm run brand:snap` (see the script header).
  **Same or faster:** a migrated page must load no slower than before (JS, CSS, fonts, server time). Nothing new
  on the page-load path; measure with a production build in a clean worktree (`perf/README.md`) and take old
  CSS/fonts away as pages move. The overhaul is the chance to make the hub faster.
- The `planning/` docs are the authoritative spec. Verbatim blocks (prompts, schemas, SQL
  patterns, thresholds, model IDs) are copied exactly. When docs conflict, the deeper spec
  wins (08/09/10 > 02–06). Settled decisions live in `planning/07-flags.md` — don't
  relitigate them.
- Build milestones strictly in order (M0→M8), one at a time, meeting each Accept criterion
  before moving on, and report at every milestone boundary.
- Environment: Next.js on Vercel; Supabase (keys in `.env.local`; tables not yet loaded —
  loading is M0); Postgres orchestration worker on GCP VM `helios-orch-worker`
  (`docs/gcp-e2-micro-worker.md`); psql 16 is installed (on user PATH; use a fresh
  terminal). Authz is app-code, not RLS (see `planning/02-data-model.md` §Authorization).
- **Worker sync:** Vercel does not run the workers. Any change to orchestration /
  drafting / extraction / send-queue worker logic or worker env vars must also
  redeploy the GCP VM via `./scripts/gcp/deploy-worker-code.sh` in the same
  session (see `.cursor/rules/gcp-worker-sync.mdc`). Social workers (Trial Reels,
  Carousels, Explainers, IG Stories) run on `helios-social-worker` instead:
  redeploy with `./scripts/gcp/deploy-social-worker.sh` (clock and contract:
  `docs/social-overnight.md`).
- **Capability and look notes:** every making tool has a `capability.ts` beside its code, and
  every pillar with its own look has a `<name>.look.ts` (registry `lib/capabilities/`). Changing what a
  tool can make, how well, or its limits, or what a look is, what marks it or what breaks it,
  means updating its note in the same change; a new tool or look gets a note. A hook reminds you.
- **Prompt caching:** Prefer cache hits over paying full input on every lead.
  See the standing rule above and `docs/prompt-caching.md`.
