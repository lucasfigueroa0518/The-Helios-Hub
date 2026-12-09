# Free vs. Paid 2.0: build contract (Stage 6)

Decisions are FVP-1 to FVP-13 in PLAN.md (same folder). Builds on top of AI Trivia's uncommitted work in the
`Helios-Hub-trivia` worktree (`feat/ai-trivia`): its schema (`model` pool origin, `frames.media`), its video render
stage and video publish, and its render helpers. **Never edit an AI Trivia file** (`lib/stories/trivia/**`,
`lib/stories/build/ai-trivia.ts`, `tests/trivia-*`); import from them. Every name below is shared; a builder who needs a
name that isn't here asks, nobody invents one.
Hard rules: no live Claude, Jev, web_search or HeyGen calls in tests or by builders (CLAUDE.md Rule 1). Prompts go
through `writeStructured` (caches tools + system). Never run `tests/*.integration.ts` or prefix-glob tests. No commits.

## 1. Names
- Series stays `free_vs_paid` ("Free vs. Paid"), days `[2, 6]`, its window and `auto:false` unchanged. Added to
  `VIDEO_SERIES` (`lib/stories/render/types.ts`).
- Pool key `fvp:<pairKey>` where `pairKey` is today's helper (`paid|free`, lower-cased). Pool origin `model`, `PoolEntry`
  kind `'fvp'`. Settings record key `fvp_daily`.
- Prompt ids `fvp-write@1`, `fvp-check@1`; Jev set `fvp-score@1`. Cost components `fvp-write`, `fvp-score`, `fvp-check`,
  `fvp-music`.
- Frame roles `fvp_cover`, `fvp_pair` (the old `paid` / `free` roles stay in the union so history still loads).
- Set payload `payload.fvp` (shape §3). Archive table `stories.fvp_archive`.
- Gone (A deletes): `fvp-pair@2`, `fvp-pair-score@1`, `fvp-verify@1`, `fvp-copy@1`, `FVP_BAR`, the S-08 dev-tool cap,
  the 90-day drop, the Ball Knowledge / GitHub Trending hints. `pairKey` and `struckPrice` stay.

## 2. Data (`db/stories_fvp2.sql`, idempotent; applied after `db/stories_ai_trivia.sql`; apply needs Lucas)
- `stories.fvp_archive(key text, payload jsonb, reason text check (reason in ('cap','check')), fact_check jsonb,
  archived_at timestamptz default now())`, index on `key`.
- Nothing else: "used" and "resting" are read from published `free_vs_paid` sets (`payload.fvp.pairs`).

## 3. Shapes (`lib/stories/fvp/types.ts`, owner A)
```ts
type PairKind = 'free_tool' | 'ai_prompt';
type AiApp = 'chatgpt' | 'claude' | 'gemini' | 'grok';            // ai_prompt only; free.name may name a variant
type FvpScorecard = { reach: number; savings: number; life_value: number; would_switch: number }; // each 0–1 (FVP-5)
type FvpPair = {
  key: string;                                   // pairKey(paid, free)
  kind: PairKind;
  paid: { name: string; price: string; period: string; url: string };
  free: { name: string; url: string; aiApp?: AiApp };
  why: string;                                   // the why-you-care line
  prompt: string | null;                         // ai_prompt: the prompt the viewer copies; free_tool: null
  photoSubject: string;                          // the task the tool does, for the photo bank
  sources: string[];
  writerScore: FvpScorecard;
};
type FvpPoolPayload = { kind: 'fvp'; pair: FvpPair; jevScore: FvpScorecard; score: number; writtenOn: string };
type FvpCheck = { verdict: 'pass' | 'fail'; price: string | null; period: string | null; problems: string[]; sources: string[] };
type FvpCoverData = { role: 'fvp_cover'; count: 2 | 3; photo?: Photo };
type FvpPairData = { role: 'fvp_pair'; kind: PairKind; paidName: string; paidPrice: string; freeName: string;
  why: string; prompt: string | null; photo?: Photo; paidLogo?: Photo; freeLogo?: Photo };
type FvpSetPayload = { pairs: FvpPair[]; scores: number[]; checks: FvpCheck[]; tries: Array<{ key: string; verdict: string; problems: string[] }>; music: FvpMusic };
```
Score = mean of the 8 numbers (4 writer + 4 Jev). `paidPrice` = `struckPrice(check.price, check.period)` (FVP-8: the price
the check confirms). Validator limits: paid/free name ≤ 28 chars, `why` ≤ 90 chars, `prompt` ≤ 25 words and ≤ 180 chars,
`photoSubject` ≤ 80; no `!`, no emoji; `prompt` present iff `ai_prompt`, `aiApp` present iff `ai_prompt`; pair key not in
any published set; paid tool not in a published set within 60 days; distinct paid tools within one day's output.

## 4. Flow and owners
| Owner | Files (one owner per file) | Delivers |
|---|---|---|
| **A: Ideas + build** | `lib/stories/fvp/{types,prompts,questions,validate,daily,history,photos}.ts`, `lib/stories/build/free-vs-paid.ts` (rewrite), `lib/stories/pool.ts`, the FVP lines in `lib/stories/prompts.ts` and `lib/stories/questions.ts` (old FVP prompts deleted), tests `tests/fvp-*.test.ts` except `tests/fvp-render-*` | `runFvpDaily(deps)` (same deps shape as `runTriviaDaily`): reads resting paid tools + recent pair keys (`history.ts`), one `fvp-write@1` call (Sonnet `settings.models.copy`, webSearch maxUses 5) for 3 pairs, validates, Jev `fvp-score@1` per pair, writes pool rows, records `fvp_daily`. The writer prompt owns: what the most people care about most (F1–F5 + Trivia's principles as they apply), the two kinds mixed freely (FVP-2), natural human copy, prompt ≤ 25 words, no skills or long setups (FVP-4). pool.ts: `fvp:` rows exempt from the not-returned and stale drops; `free_vs_paid` capped at 20 every refresh (dropped → `fvp_archive` reason `cap`). `buildFreeVsPaid`: pool best first → `fvp-check@1` (Sonnet, webSearch maxUses 3: still charges, at what price; free swap still free and does the job; the prompt would do it) → fail: archive reason `check`, remove from pool → stop at 3 passes with ≥ 1 `ai_prompt` and distinct paid tools; at most 6 checks (FVP-13); ≥ 2 passes incl. ≥ 1 `ai_prompt` → set, else skip with `payload.fvp.tries` logged. Photos (`photos.ts`, FVP-12): **photo bank only** via the bank reader (cleared licences, 7-day rule, no credits shown): cover = money/subscription motif, rotating; pair = `photoSubject`, else money motif, else none (dark backdrop, logged). Logos: today's finder logo route for both tools (the AI app's logo for `ai_prompt`). Music: `pickFvpMusic` (from B). Returns frames `[fvp_cover, fvp_pair × n]`, payload.fvp, pool rows marked used. |
| **B: Video** | `lib/stories/fvp/render/**` (FvpSlide.tsx, fvp.css, timeline.ts, clip.ts, audio.ts, index.ts, assets/), `lib/stories/fvp/music.ts`, tests `tests/fvp-render-*.test.ts` | `pickFvpMusic(deps)`: Trivia's HeyGen picker reused (import from `lib/stories/trivia/music.ts`), not a track used in the last 10 FVP sets, master length n × 5 s. `renderFvpClips(frames: FvpFrameInput[], music: FvpMusic, deps): {clips:[{role, mp4, poster}]}`: one 5.0 s clip per frame, 1080×1920, 30 fps. Look (FVP-10): Instagram story-editor native, as AI Trivia's AT-33–AT-37 (read `lib/stories/trivia/render/TriviaSlide.tsx`, `trivia.css`): Classic text (Inter Medium, `lib/stories/render/assets`) in highlight boxes, sticker-like white cards, pen marks, everything level, no credits. Cover, 3 elements: the title "N FREE TOOLS THAT CAN REPLACE WHAT YOU'RE CURRENTLY PAYING FOR" really big, "(Not Sponsored)" smaller, "Tap" + pen arrow pointing right. Pair, ≤ 4 elements: REPLACE row (white card: label, paid logo, name, price), WITH row (orange box: label, free logo, name), the why line (soft dark box), the prompt (ai_prompt only) in Instagram's Typewriter style (Courier Prime stand-in, copied with its OFL from `explainers/reel-ai-drama/kit/fonts`) on a white box. Motion (Stage 5b): everything visible at frame 0; one pen-tool strike drawn across the paid price on each pair clip, timed to the beat nearest 0.4 s within 0.3–0.6 s, with a marker-write sound (`explainers/design/sfx/freesound/marker-write`, credited in `assets/CREDITS.md`); the slow photo drift with Trivia's ambient bed under it; no sting (FVP-11). Music continuous across the clips (clip k plays from `startMs + k × 5000`); loudnorm, AAC 192k, 48 kHz like Trivia. Contrast checked at 0, 1, 2.5, 4.9 s. Poster: cover 4.5 s, pair 1.0 s. Reuse Trivia's `beats.ts`, `pen.ts`, `preflight.ts` and audio helpers by import. |
| **C: Plumbing** | `lib/stories/render/types.ts` (roles, `VIDEO_SERIES`), `lib/stories/render-stage.ts` (dispatch the clip renderer and the music plan by series: `payload.trivia.music` / `payload.fvp.music`), `lib/stories/worker.ts` (`runFvpDaily` once per pool day after the 3:00 refresh, as Trivia's), `lib/stories/build/index.ts` (FVP reads no intake order), `lib/intake/*` (drop FVP's order), `db/stories_fvp2.sql`, hub labels for the new roles and `fvp_archive`, `docs/social-overnight.md`, tests `tests/fvp-plumbing-*.test.ts` | Series wiring as above; the video render and publish paths AI Trivia added take FVP sets unchanged (3–4 `video_url` containers, in order); `originLabel` `model` reads "AI writer" (both series). Old FVP history still reads in the hub. The per-hour rule holds: the Stories render does not overlap another video render on the VM. |

Interfaces: A exports `runFvpDaily`, `buildFreeVsPaid`, the types; B exports `pickFvpMusic`, `renderFvpClips`, `FvpMusic`,
`FvpFrameInput`; C calls them and owns no FVP logic.

## 5. Acceptance (pass/fail, offline)
- A: with a stubbed `create`, `runFvpDaily` writes 3 pool rows; the validator rejects `!`, emoji, a 26-word prompt, a
  `free_tool` with a prompt, a resting paid tool, a used pair key. Pool cap: 21 rows → 20, dropped row in `fvp_archive`.
  Builder: canned check fails archive and move on; 3 passes without an `ai_prompt` keep checking for one; 6 tries cap;
  < 2 passes → skip with tries logged; a pass → frames `[fvp_cover, fvp_pair × n]`, cover `count` = n, `paidPrice`
  from the check. Photos: bank-only (a stub finder that would search the web is never called for backgrounds).
- B: on a fixture, n + 1 MP4s of 5.0 s ± 0.05, 1080×1920, 30 fps, with audio; element counts (cover 3, pair ≤ 4) via
  `data-el`; strike within ± 1 frame of its beat; contrast passes; music continuous across clip boundaries (the opt-in
  render test, like Trivia's).
- C: `npm test` passes; `tsc --noEmit` clean; a `free_vs_paid` set flows through `tests/stories-harness.ts` (PGlite):
  build (stubbed) → render (stubbed clips) → publish (stubbed graph) with `video_url` containers.
- Every prompt diff passes the review lens (altitude, no examples, no contradictions, single ownership, strength
  matches intent).

## 6. Not in this build
Applying either schema to production, the social VM deploy and the first live run: all Lucas's go-ahead (Stage 8).
