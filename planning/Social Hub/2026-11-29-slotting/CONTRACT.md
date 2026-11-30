# Slotting per type + one pool: shared contract (2026-11-29)

Decisions T1–T3 and the gap list G1–G7 are in `plan.md` (same folder). Everything in `../2026-11-28-slotting/CONTRACT.md`
still holds (ring order, RingEntry, unslottedSql rejoin, REJOIN_MAX_UNAPPROVED, UNAPPROVED_MADE_DAYS, per-worker rules
1–6). Do not rename or re-shape anything here; if you need a change, stop and report it.

## Shared, owned by the lead (read-only for builders)
- `TYPE_CONFIG[v].freshness: 'evergreen' | 'time_sensitive'` (lib/content-type/config.ts).
- `poolFreshness(v, series?)` (lib/content-type/pool-rules.ts): the only reader of the tag. `ringRule(v)` (ring.ts) uses it.
- `groupScore(scores)` (lib/social-hub/ring.ts): the mean of known item scores, else null. Use it for any made post or
  set that holds several ideas, and for the set the night would make (the same items it would take), so the two compare like for like.
- ring.ts, lead.ts, unslot.ts, config.ts, pool-rules.ts: no builder edits these.

## The rules each fix must meet
- **R1 (G1) Nothing books a made post outside the ring.** A loop outside the night fill may book a made post only onto
  its own target day (the day it was made for, still ahead) when that day's slot is free and nothing higher in the ring
  holds it. That covers a post the night already chose, approved later. A post whose target day passed (rejoin)
  is booked only by the night fill's ring, never by approval time.
- **R2 (G2) A seat counts only when it is filled.** An unmade winner that cannot be made (render or spend cap, refused
  request, failed request) does not use the seat. The fill goes on down the ring, where a made post can take it.
- **R3 (G3, G5) Made sets and posts compete in their type's ring.** Evergreen Stories series (ai_trivia, real_or_ai)
  and Field Notes: before the night makes a new set or post for a day, the ring compares every unbooked made one with
  the one the night would make. Eligible = approved, or unapproved inside UNAPPROVED_MADE_DAYS with at most
  REJOIN_MAX_UNAPPROVED passes, not held by `unslottedSql(…, { rejoin: true })`. Score = `groupScore`; ties go to the
  made one. A made winner is booked (rescheduled) onto that day, never remade. The old "approved rejoins take the first
  free day" path goes, replaced by this. Morning Download (time-sensitive) is unchanged: its made set competes only for its own day.
- **R4 (G4, T2) Trivia order:** pins (ring order) → served questions → the rest. The opponent lean (`leanOrder`) may
  reorder only the unpinned part.
- **R5 (G6) Carousels:** a fresh story whose made post is for another day competes as an unmade idea (inside its window).
  The ring and made state load on every run path, not only when `promoteLib` is set; if a path truly cannot, report it.
- **R6 (G7) Hand moves survive shortlists.** Morning Download: pinned stories skip the shortlist cut and the rerank,
  and stay ahead in pin order. Last Few Days: drags survive the shortlist the way pins already do.
- **R7 (T3) One pool.** Tabs become `Pool | Settings` (default `Pool`). One list in ring order (`ringQueue`), where each
  row is an idea with `made: PoolMade | null`:
  `PoolMade { postId: string; state: PoolRowState; stateWord: string; when: string | null; madeDaysAgo: number }`
  (state from `madeRowState`). A made post with no source idea (Stories sets, Last Few Days, AI Events, Carousels
  without `story_id`, Field Notes date posts) is its own row, with `idea` null and `made` set, placed by its own score
  (`groupScore` where it holds several). A Field Notes post marks every tip in `row.tips`. Rejected posts, and those
  outside the 30-day made window or the 7-day time-sensitive stale rule, show no mark. Clicking the mark opens the
  existing PostPanel; clicking the idea opens IdeaPanel. Pin, drag, archive and Make it stay on idea rows. A made idea's
  Make it says it is made and opens the post instead of making it again. No new panels; type bits only via the standard
  slots (`postExtras`, `ideaExtras`, header, Settings). Copy that says "the Made tab" says "the pool".

## Ownership (one owner per file)
| Builder | Gaps | Files |
|---|---|---|
| A, Explainers + AI Drama | G1, G2 | `lib/explainers/**`, `lib/reel-ai-drama/**`, `scripts/explainers_worker.ts`, `scripts/reel_ai_drama_worker.ts`, their tests |
| B, Stories | G3, G4, G7 (Morning Download) | `lib/stories/**`, `scripts/stories_worker.ts` if any, their tests |
| C, Field Notes + Carousels + LFD | G5, G6, G7 (LFD) | `lib/field-notes/**`, `lib/social/overnight/**`, `lib/social/store/pg.ts`, `scripts/social_daily.ts`, `lib/lfd/**`, their tests |
| D, One pool | T3 | `lib/content-type/pool-view.ts`, `lib/content-type/state.ts` (copy), `lib/content-type/model.ts`, `components/content-type/**`, `app/reels/reels-hub.tsx` (pool use only), `lib/publishing/actions/*` (copy only), their tests |

Sibling sessions share this checkout (Health tab, Calendar, Caps audit). Touch nothing outside your files. In
particular, never touch `lib/social-hub/health/**`, calendar components or `views/week.ts`.

## Acceptance (each builder)
- `npx tsc --noEmit -p .` shows no errors in your files.
- `npx tsx --test tests/<your files>.test.ts` passes. Existing tests change only where they pin behaviour these rules
  change; say which and why.
- New offline tests in `tests/slot-ring-2-<area>.test.ts`, with stubbed queries and no DB, network or model calls.
  They cover each of your rules, including the failure paths (a cap hit continues down the ring, booking failure continues).
- No commits, branches, deploys, live runs, DB writes or prompt-caching changes.
- Report: files changed, behaviour changes, tests changed, anything you could not do or any call you made.
