#!/usr/bin/env bash
# Ship repo code to the social worker VM and (re)install its systemd units.
# The social VM owns /opt/helios-social; it never touches helios-orch-worker.
#
#   ./scripts/gcp/deploy-social-worker.sh
#
# Units: every scripts/gcp/<name>.service listed in SOCIAL_UNITS is copied in.
# The default is all four social units: every one runs from /opt/helios-social/app,
# which this script replaces, so leaving one out strands it on a deleted folder (D34).
# A unit is restarted only if it is already enabled on the VM, so a new unit
# stays off until someone runs `sudo systemctl enable --now <name>` there.
#
# Secrets: /opt/helios-social/worker.env lives on the VM. Pass
# SOCIAL_WORKER_ENV_FILE=path to replace it; otherwise it is left alone.
#
# Guards (each restart kills whatever a worker is doing):
#   - refuses while a run, job or build is in flight (read from DATABASE_URL in
#     .env.local); FORCE_DEPLOY=1 deploys anyway
#   - refuses with uncommitted changes to tracked files, since the whole working
#     tree ships; ALLOW_DIRTY=1 deploys them anyway
# The units are stopped before /opt/helios-social/app is replaced and started
# after the install, so no worker runs from a half-installed folder.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

PROJECT="${GCP_PROJECT:-helios-influencer-network}"
# Both worker VMs live in Montreal next to the Supabase database (ca-central-1) since 2026-11-24.
ZONE="${SOCIAL_ZONE:-${GCP_ZONE:-northamerica-northeast1-a}}"
INSTANCE="${SOCIAL_INSTANCE:-helios-social-worker}"
UNITS="${SOCIAL_UNITS:-helios-reels helios-social helios-explainers helios-stories helios-publisher helios-reel-ai-drama helios-wild-card}"
ENV_FILE="${SOCIAL_WORKER_ENV_FILE:-}"
IAP=""
if [[ "${GCP_SSH_IAP:-}" == "1" ]]; then
  IAP="--tunnel-through-iap"
fi

command -v gcloud >/dev/null 2>&1 || { echo "gcloud not found. brew install --cask google-cloud-sdk, then gcloud auth login"; exit 1; }

if [[ "${ALLOW_DIRTY:-}" != "1" ]] && [[ -n "$(git status --porcelain --untracked-files=no 2>/dev/null)" ]]; then
  echo "Uncommitted changes to tracked files would ship to the VM:" >&2
  git status --short --untracked-files=no >&2
  echo "Commit them first, or run with ALLOW_DIRTY=1 to deploy them anyway." >&2
  exit 1
fi

if [[ "${FORCE_DEPLOY:-}" != "1" ]]; then
  DB_URL="$(grep -E '^DATABASE_URL=' .env.local 2>/dev/null | head -1 | cut -d= -f2- | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//' || true)"
  if [[ -n "${DB_URL}" ]] && command -v psql >/dev/null 2>&1; then
    # A schema not applied yet (ai_events) must not fail the whole check open: its line joins only once the table exists.
    AI_EVENTS_INFLIGHT=""
    if [[ "$(psql "${DB_URL}" -Atc "SELECT to_regclass('ai_events.runs') IS NOT NULL" 2>/dev/null || true)" == "t" ]]; then
      AI_EVENTS_INFLIGHT="UNION ALL SELECT 'ai events run ' || id FROM ai_events.runs WHERE status = 'running'"
    fi
    # The same for Field Notes: its line joins only once its schema is applied.
    FIELD_NOTES_INFLIGHT=""
    if [[ "$(psql "${DB_URL}" -Atc "SELECT to_regclass('field_notes.runs') IS NOT NULL" 2>/dev/null || true)" == "t" ]]; then
      FIELD_NOTES_INFLIGHT="UNION ALL SELECT 'field notes run ' || id FROM field_notes.runs WHERE status = 'running'"
    fi
    # AI Drama Reels (reel_ai_drama): a running job or a running Develop / Calibrate click, once its schema is applied.
    DRAMA_INFLIGHT=""
    if [[ "$(psql "${DB_URL}" -Atc "SELECT to_regclass('reel_ai_drama.requests') IS NOT NULL" 2>/dev/null || true)" == "t" ]]; then
      DRAMA_INFLIGHT="UNION ALL SELECT 'ai drama job ' || id FROM reel_ai_drama.jobs WHERE status = 'running' UNION ALL SELECT 'ai drama request ' || id FROM reel_ai_drama.requests WHERE status = 'running'"
    fi
    # A Targeted Revision mid-run (any type: the agent may be paying for a render); joins once its schema is applied.
    REVISIONS_INFLIGHT=""
    if [[ "$(psql "${DB_URL}" -Atc "SELECT to_regclass('revisions.requests') IS NOT NULL" 2>/dev/null || true)" == "t" ]]; then
      REVISIONS_INFLIGHT="UNION ALL SELECT 'revision ' || id FROM revisions.requests WHERE status = 'running'"
    fi
    # Wild Card (wild_card): a running night, "Make it" or revise, or a running seed, once its schema is applied.
    WILD_CARD_INFLIGHT=""
    if [[ "$(psql "${DB_URL}" -Atc "SELECT to_regclass('wild_card.seeds') IS NOT NULL" 2>/dev/null || true)" == "t" ]]; then
      WILD_CARD_INFLIGHT="UNION ALL SELECT 'wild card ' || kind || ' run ' || id FROM wild_card.runs WHERE state = 'running' UNION ALL SELECT 'wild card seed ' || id FROM wild_card.seeds WHERE state = 'running'"
    fi
    INFLIGHT="$(psql "${DB_URL}" -Atc "
      SELECT 'carousel run ' || id FROM social.runs WHERE status = 'running'
      UNION ALL SELECT 'reels run ' || id FROM reels.runs WHERE status = 'running'
      UNION ALL SELECT 'reels copy job ' || id FROM reels.copy_jobs WHERE status = 'running'
      UNION ALL SELECT 'reels visual job ' || id FROM reels.visual_jobs WHERE status = 'running'
      UNION ALL SELECT 'reels video job ' || id FROM reels.video_jobs WHERE status = 'running'
      UNION ALL SELECT 'explainer job ' || id FROM explainers.jobs WHERE status = 'running'
      UNION ALL SELECT 'story set ' || id FROM stories.sets WHERE status = 'building'
      UNION ALL SELECT 'last few days run ' || id FROM lfd.runs WHERE status = 'running'
      ${AI_EVENTS_INFLIGHT}
      ${FIELD_NOTES_INFLIGHT}
      ${DRAMA_INFLIGHT}
      ${REVISIONS_INFLIGHT}
      ${WILD_CARD_INFLIGHT}
      UNION ALL SELECT 'publish ' || id FROM social_hub.publish_attempts WHERE status IN ('creating', 'processing', 'publishing')" 2>/dev/null || echo 'CHECK_FAILED')"
    if [[ "${INFLIGHT}" == "CHECK_FAILED" ]]; then
      echo "Could not check for in-flight work; deploying anyway (FORCE_DEPLOY=1 silences this)." >&2
    elif [[ -n "${INFLIGHT}" ]]; then
      echo "Work is in flight; a deploy restarts every worker and kills it:" >&2
      echo "${INFLIGHT}" >&2
      echo "Wait for it to finish, or run with FORCE_DEPLOY=1." >&2
      exit 1
    fi
  else
    echo "No DATABASE_URL in .env.local or no psql: skipping the in-flight check." >&2
  fi
fi

echo "Deploying social workers (${UNITS}) → ${INSTANCE} (${ZONE}, project ${PROJECT})"

ARCHIVE="$(mktemp -t helios-social-XXXXXX).tgz"
# Remote files carry a per-deploy stamp: /tmp is shared and sticky, so a file another person's deploy left there
# (owned by their user) can't be overwritten, and fixed names made the next person's deploy fail.
STAMP="$(date +%Y%m%d%H%M%S)-$$"
REMOTE_ARCHIVE="/tmp/helios-social-app-${STAMP}.tgz"
REMOTE_ENV="/tmp/social-worker-${STAMP}.env"
UNIT_STAGE="$(mktemp -d -t helios-social-units-XXXXXX)"
trap 'rm -rf "${ARCHIVE}" "${UNIT_STAGE}"' EXIT
# macOS tar adds a "._name" AppleDouble file for every file with an extended attribute (all of them:
# com.apple.provenance). They start with NUL bytes; an explainer render that copied the kit read one and
# failed (invalid byte sequence 0x00). COPYFILE_DISABLE stops them; the ._* exclude is for other tars.
# The local worktrees are whole repo copies the workers never use.
# Local-only files under planning/ (review renders, audition clips) are not code: only tracked planning docs ship.
PLANNING_EXCLUDES="$(mktemp)"
{ git ls-files --others --directory -- planning || true; git ls-files --others --ignored --exclude-standard --directory -- planning || true; } 2>/dev/null \
  | sed -e 's#/$##' -e 's#^#./#' | sort -u > "${PLANNING_EXCLUDES}"
COPYFILE_DISABLE=1 tar -czf "${ARCHIVE}" \
  --exclude-from="${PLANNING_EXCLUDES}" \
  --exclude='._*' \
  --exclude='./.worktrees' \
  --exclude='./.claude/worktrees' \
  --exclude='./.git' \
  --exclude='./node_modules' \
  --exclude='./.next' \
  --exclude='./.env.local' \
  --exclude='./scripts/gcp/worker.env' \
  --exclude='./.cursor' \
  --exclude='./helios_text_engine/.venv' \
  --exclude='./runs' \
  --exclude='./Claude outputs' \
  --exclude='./.explainers-local' \
  --exclude='./.stories-local' \
  --exclude='./.wild-card' \
  --exclude='./.memes-local' \
  --exclude='./.venv-rembg' \
  --exclude='./.tmp' \
  --exclude='./.vercel' \
  --exclude='./__MACOSX' \
  --exclude='./Content Review *' \
  --exclude='./outreach brain' \
  --exclude='./exports/stories' \
  --exclude='./explainers/smoke/.out' \
  --exclude='./explainers/design/sfx/dropins' \
  .

# Sound drop-ins (explainers/design/sfx/dropins, a link to a local folder of packs; catalog-inbox.json
# names their files): they live on the VM in /opt/helios-social/sfx-dropins, outside the app folder
# every deploy replaces, and the app links them in below. SYNC_SFX_DROPINS=1 uploads the local packs
# (about 165 MB, once and whenever packs are added); without it the VM keeps the packs it has.
DROPINS_ARCHIVE=""
REMOTE_DROPINS="/tmp/helios-sfx-dropins-${STAMP}.tgz"
if [[ "${SYNC_SFX_DROPINS:-}" == "1" ]]; then
  [[ -d explainers/design/sfx/dropins/ ]] || { echo "SYNC_SFX_DROPINS=1 but explainers/design/sfx/dropins is missing" >&2; exit 1; }
  DROPINS_ARCHIVE="$(mktemp -t helios-sfx-dropins-XXXXXX).tgz"
  trap 'rm -rf "${ARCHIVE}" "${UNIT_STAGE}" "${DROPINS_ARCHIVE}"' EXIT
  COPYFILE_DISABLE=1 tar -czf "${DROPINS_ARCHIVE}" --exclude='._*' -C explainers/design/sfx/dropins/ .
  gcloud compute scp ${IAP} --zone="${ZONE}" --project="${PROJECT}" "${DROPINS_ARCHIVE}" "${INSTANCE}:${REMOTE_DROPINS}"
fi

gcloud compute scp ${IAP} --zone="${ZONE}" --project="${PROJECT}" \
  "${ARCHIVE}" "${INSTANCE}:${REMOTE_ARCHIVE}"

UNIT_FILES=()
for unit in ${UNITS}; do
  [[ -f "scripts/gcp/${unit}.service" ]] || { echo "Missing scripts/gcp/${unit}.service" >&2; exit 1; }
  cp "scripts/gcp/${unit}.service" "${UNIT_STAGE}/${STAMP}-${unit}.service"
  UNIT_FILES+=("${UNIT_STAGE}/${STAMP}-${unit}.service")
done
gcloud compute scp ${IAP} --zone="${ZONE}" --project="${PROJECT}" "${UNIT_FILES[@]}" "${INSTANCE}:/tmp/"

if [[ -n "${ENV_FILE}" ]]; then
  gcloud compute scp ${IAP} --zone="${ZONE}" --project="${PROJECT}" "${ENV_FILE}" "${INSTANCE}:${REMOTE_ENV}"
fi

gcloud compute ssh ${IAP} "${INSTANCE}" --zone="${ZONE}" --project="${PROJECT}" --command="
  set -euo pipefail
  # One deploy at a time: each one deletes and re-unpacks the app folder, so two at once leave it half-built
  # (2026-11-24: two sessions overlapped and every worker stopped with no package.json).
  # The lock is the app's parent folder, opened read-only: every deploy user can open it, and
  # flock works on a read-only handle. A file in /tmp did not work: /tmp is sticky with
  # protected_regular, so the first deployer's lock file could not be opened by anyone else
  # (2026-11-29: Tommy's left lock blocked the next deploy with 'Permission denied').
  exec 9</opt/helios-social
  if ! flock -n 9; then echo 'ERROR: another deploy is running on the VM. Nothing was stopped or replaced; try again when it finishes.' >&2; exit 1; fi
  if [[ -f ${REMOTE_ENV} ]]; then
    sudo mv ${REMOTE_ENV} /opt/helios-social/worker.env
    sudo chmod 600 /opt/helios-social/worker.env
  fi
  if [[ ! -f /opt/helios-social/worker.env ]]; then
    echo 'Missing /opt/helios-social/worker.env on the VM. Pass SOCIAL_WORKER_ENV_FILE=… once.' >&2
    exit 1
  fi
  # Fail fast on a dead Anthropic key (the deploy-worker-code.sh probe, for this VM). A bad key in
  # worker.env made every IG Stories build 401 overnight. Only 401/403 block; a network blip or
  # rate limit does not. One 1-token ping, key never printed.
  KEY=\$(sudo grep -E '^ANTHROPIC_API_KEY=' /opt/helios-social/worker.env | head -1 | cut -d= -f2- | tr -d '\"\\r')
  if [[ -z \"\${KEY}\" ]]; then
    echo 'ERROR: ANTHROPIC_API_KEY missing in /opt/helios-social/worker.env. Pass SOCIAL_WORKER_ENV_FILE=… with a working key.' >&2
    exit 1
  fi
  KEY_STATUS=\$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 https://api.anthropic.com/v1/messages \
    -H \"x-api-key: \${KEY}\" -H 'anthropic-version: 2023-06-01' -H 'content-type: application/json' \
    -d '{\"model\":\"claude-haiku-4-5-20251001\",\"max_tokens\":1,\"messages\":[{\"role\":\"user\",\"content\":\"ping\"}]}' || true)
  if [[ \"\${KEY_STATUS}\" == '401' || \"\${KEY_STATUS}\" == '403' ]]; then
    echo \"ERROR: ANTHROPIC_API_KEY in worker.env was rejected (HTTP \${KEY_STATUS}). Nothing was stopped or replaced. Sync a working key from .env.local and redeploy with SOCIAL_WORKER_ENV_FILE=….\" >&2
    exit 1
  fi
  # Every social unit runs as helios (not root): Claude Code refuses
  # --dangerously-skip-permissions as root, and the Explainers render agent needs it.
  # System packages stay root; node_modules, browsers and the venv belong to helios.
  H=/opt/helios-social/home
  PW=/opt/helios-social/ms-playwright
  id -u helios >/dev/null 2>&1 || sudo useradd --system --user-group --home-dir \${H} --shell /usr/sbin/nologin helios
  # Stop before the folder is replaced: a worker must never run from a half-installed app.
  for unit in ${UNITS}; do
    if systemctl is-active --quiet \${unit}; then sudo systemctl stop \${unit}; fi
  done
  sudo rm -rf /opt/helios-social/app
  sudo mkdir -p /opt/helios-social/app /opt/helios-social/explainers/jobs /opt/helios-social/explainers/storage /opt/helios-social/wild-card \${H} \${PW}
  sudo tar -xzf ${REMOTE_ARCHIVE} -C /opt/helios-social/app --no-same-owner
  # the sound drop-ins: replaced when this deploy uploaded them, then linked into the app's library
  if [[ -f ${REMOTE_DROPINS} ]]; then
    sudo rm -rf /opt/helios-social/sfx-dropins.new && sudo mkdir -p /opt/helios-social/sfx-dropins.new
    sudo tar -xzf ${REMOTE_DROPINS} -C /opt/helios-social/sfx-dropins.new --no-same-owner
    sudo rm -rf /opt/helios-social/sfx-dropins && sudo mv /opt/helios-social/sfx-dropins.new /opt/helios-social/sfx-dropins
    rm -f ${REMOTE_DROPINS}
  fi
  if [[ -d /opt/helios-social/sfx-dropins ]]; then
    sudo chown -R helios:helios /opt/helios-social/sfx-dropins
    sudo ln -sfn /opt/helios-social/sfx-dropins /opt/helios-social/app/explainers/design/sfx/dropins
  fi
  sudo chown -R helios:helios /opt/helios-social/app /opt/helios-social/explainers /opt/helios-social/wild-card \${H} \${PW}
  sudo chmod -R go-w /opt/helios-social/app && sudo chmod 755 /opt/helios-social/app
  AS_HELIOS=\"sudo -u helios env HOME=\${H} PLAYWRIGHT_BROWSERS_PATH=\${PW} HYPERFRAMES_NO_TELEMETRY=1\"
  cd /opt/helios-social/app
  \${AS_HELIOS} python3 -m venv helios_text_engine/.venv
  # librosa measures song BPM for the Trial Reels song pool (D-175).
  \${AS_HELIOS} helios_text_engine/.venv/bin/pip install -q pillow numpy librosa
  \${AS_HELIOS} npm ci
  # Headless Chromium for carousel slides and story frames: system libs as root, the browser as helios.
  # Never fatal: the workers are already stopped and the app replaced, so an exit here leaves every worker down.
  # On 2026-12-09 the Ubuntu mirror returned 404 for dbus/cups security updates (even after an update) and did
  # exactly that; the libs from earlier installs were present and Chromium launched fine.
  sudo apt-get update -qq || true
  sudo npx --no-install playwright install-deps chromium || echo 'WARNING: playwright install-deps failed (apt); keeping the system libs already installed. Check that Chromium launches.' >&2
  \${AS_HELIOS} npx --no-install playwright install chromium
  # Explainer Reels: pinned HyperFrames CLI + Agent SDK, Chrome for renders, the agent sandbox.
  command -v bwrap >/dev/null && command -v socat >/dev/null && command -v unzip >/dev/null || sudo apt-get install -y -qq bubblewrap socat unzip
  # IG Stories: color emoji for the homemade frames.
  fc-list | grep -qi 'Noto Color Emoji' || sudo apt-get install -y -qq fonts-noto-color-emoji
  # Video finder (MD/LFD clips, MD-LFD D16): ffmpeg from apt; yt-dlp kept current in its own venv (YouTube changes
  # often). yt-dlp solves YouTube's player JS with a runtime; Node is already here, so helios's config enables it.
  command -v ffmpeg >/dev/null || sudo apt-get install -y -qq ffmpeg
  sudo python3 -m venv /opt/helios-social/yt-dlp && sudo /opt/helios-social/yt-dlp/bin/pip install -q -U 'yt-dlp[default]' && sudo ln -sfn /opt/helios-social/yt-dlp/bin/yt-dlp /usr/local/bin/yt-dlp
  \${AS_HELIOS} mkdir -p \${H}/.config/yt-dlp && echo '--js-runtimes node' | sudo -u helios tee \${H}/.config/yt-dlp/config >/dev/null
  (cd explainers/runtime && \${AS_HELIOS} npm ci --no-audit --no-fund && \${AS_HELIOS} npx --no-install hyperframes browser ensure || true)
  for unit in ${UNITS}; do
    sudo cp /tmp/${STAMP}-\${unit}.service /etc/systemd/system/\${unit}.service
  done
  sudo systemctl daemon-reload
  # This deploy's own uploads, installed now (each deploy cleans up only its own stamped files).
  rm -f ${REMOTE_ARCHIVE} /tmp/${STAMP}-*.service
  for unit in ${UNITS}; do
    if systemctl is-enabled --quiet \${unit}; then
      sudo systemctl restart \${unit}
      sudo systemctl --no-pager status \${unit} | head -5 || true
    else
      echo \"\${unit}: installed, not enabled (enable with: sudo systemctl enable --now \${unit})\"
    fi
  done
"

echo "Deployed to ${INSTANCE}."
