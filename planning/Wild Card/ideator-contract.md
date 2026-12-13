# Wild Card ideator: build contract (2026-12-04)

Plan and decisions: `ideator.md` (Lucas's calls 1–17, the card pool, the approved flow). This file
fixes every name more than one owner touches. Code paths are under `lib/wild-card/ideator/`
unless shown.

## Hard limits for every owner

- **No live model calls and no network.** Tests stub `MessagesCreate` with canned responses. Never
  run a script without `--stub`. Never run `tests/*.integration.ts`.
- **No database in tests or dev runs.** The live hub providers are SELECT-only and are exercised by
  nobody but the runner (and one read-only smoke by the lead).
- **Prompt caching on every request** (CLAUDE.md). Tools → system → messages; the system text is
  deterministic.
- Don't edit files you don't own. If a contract name is wrong or missing, say so in your report.
- Run tests with `npx tsx --test tests/<file>.test.ts`, report pass/fail counts and failing names
  only. Run `npx tsc --noEmit -p .` filtered to your files.

## Files and owners

| File | Owner | What |
|---|---|---|
| `types.ts` | lead (done) | Every shared type and limit. Read it first. |
| `prompts.ts` | lead (done) | Systems, user messages, tool definitions, schemas. Copy nothing out of it; import. |
| `card-text.ts` | lead (done) | `indexLine()`, `cardText()`, `clip()`. |
| `judge/prefix.ts` (`offLimits` option), `judge/questions.ts` (`ideaRuleQuestions`) | lead (done) | Rule wording has one home. |
| `pool.ts`, `report.ts`, `trend/store.ts`, `trend/report.ts`, `tests/wild-card-ideator-pool.test.ts` | **Builder A** | The pool and the report |
| `loop.ts`, `validate.ts`, `lookups.ts`, `brainstorm.ts`, `critic.ts`, `brief.ts`, `run.ts`, `hub-live.ts`, `stub.ts`, `trend/llm.ts`, `tests/wild-card-ideator-calls.test.ts` | **Builder B** | The three calls, lookups, stub |
| `scripts/wild_card_ideator.ts`, `scripts/wild_card_trend.ts`, docs | lead | Runners and docs |

## Builder A: the pool

`pool.ts` exports (all pure except the archive file helpers):

- `ageDaysAt(takenAt: string, now: Date): number`
- `strengthAt(c: Pick<PoolCard, 'judgement' | 'input'>, now: Date): { strength: number; failedGate: string | null; ageDays: number }`
  — `evaluateGates(judgement, { format: input.facts.format, ageDays })`, then
  `usefulness(overall_useful, bucketValues(judgement, ageDays))`, all from `trend/rank.ts` (weak
  gates included as rank applies them). No new scoring logic.
- `newPoolCard(a: { input; runDir; judgement; questionSet; card; now }): PoolCard` — strength from
  `strengthAt`, thumb null, note null.
- `upkeep(pool, now, questionSet): { pool; left: ArchivedCard[]; stale: string[] }` — re-scores every
  card at today's age. A card whose `questionSet` differs is **stale**: kept, not re-scored, listed.
  A failed gate removes a card: `pop_moment` → `'moment-passed'`, any other → `'gated'`. Thumbs-up
  cards never leave through upkeep. Then trims capped cards (thumb ≠ 'up') to `POOL_SIZE`, weakest out
  as `'beaten'`. Returns the pool strongest first.
- `planAdmission(pool, candidates, archivedIds: ReadonlySet<string>, opts?: { size?; maxNew?; maxPerPage? }): AdmissionPlan`
  — candidates strongest first (ties: postId). For each: in pool → `'in-pool'`; archived →
  `'archived'`; `maxNew` reached → `'nightly-limit'`. If its page already holds `maxPerPage` capped
  cards, it must beat that page's weakest (evicts it). Else, while capped cards < `size`, it's
  admitted; once full, it must beat the weakest capped card (evicts it). Not stronger →
  `'not-stronger'`. Simulate: admitted cards join the working pool with strength = usefulness.
  Thumbs-up cards count toward neither the cap nor the page limit and are never evicted.
- `admitCards(pool, entries: PoolCard[], now, opts?): { pool; left: ArchivedCard[]; skipped: string[] }`
  — the same rule over real cards (an entry whose card failed is simply absent, so its planned
  eviction doesn't happen). Evicted → `'beaten'`.
- `markUsed(pool, postId, briefId, now): { pool; left: ArchivedCard | null }` → `'used'`.
- `applyThumb(pool, archive: ArchivedCard[], postId, thumb: 'up' | 'down', note: string | null, now): { pool; left: ArchivedCard | null; restored: boolean }`
  — up: sets thumb (and note) in the pool, or restores the newest archived copy into the pool
  (`restored: true`); down: removes it → `'thumbs-down'`. Unknown id → throws.
- `archivePath(storePath: string): string` → `card-archive.jsonl` beside the store.
- `appendArchive(file, cards: ArchivedCard[]): Promise<void>` (JSONL append, mkdir -p);
  `readArchive(file): Promise<ArchivedCard[]>` (missing → `[]`).
- `dontCopyFrom(archive, pool): ArchivedCard[]` — reason `'thumbs-down'`, not back in the pool,
  newest per post, newest first, at most `DONT_COPY_SHOWN`.
- `addBriefLog(log: BriefLogEntry[], entry, now): BriefLogEntry[]` — appends, drops entries older
  than `BRIEF_LOG_DAYS`.
- `toArchived(c, reason, now, briefId = null): ArchivedCard`.

`trend/store.ts`: `TrendStore` gains `cardPool: PoolCard[]` and `briefLog: BriefLogEntry[]`;
`emptyStore()` sets both to `[]`; old files load with both `[]`. `version` stays 1.

`report.ts` (HTML strings, using `trend/html.ts` helpers and the run report's look):

- `renderPoolSection(i: { pool: PoolCard[]; admitted: string[]; left: ArchivedCard[]; stale: string[]; plan: AdmissionPlan | null; reportDir: string; rootDir: string }): string`
  — one line of counts (pool size, new tonight, left tonight by reason, stale); the pool strongest
  first: first image (path relative to `reportDir`, from `rootDir/runDir/file`), @page linked to the
  permalink, format, strength (2 dp), age in days, the trick (`borrowWhat`), badges New / ★; then
  "Left tonight" with reasons.
- `renderIdeatorSection(n: IdeatorNight, pool: PoolCard[], reportDir: string, rootDir: string): string`
  — the brief first (title, what it says, format and tools, borrowed trick with its card, hook,
  CTA, facts with links, dropped facts, for the maker, stands); then the critic (winner and why,
  ranking with reasons, cuts with reason, rule and detail); then every idea (card, says, source with
  links, format, tools, hook, CTA, facts, why it works); then stats per call (turns, searches,
  tokens, cost) and failures. A night with no brief says why.
- `writeIdeatorPage(file: string, a: { title: string; sections: string[] }): Promise<string>` — a
  standalone page (seeded runs).

`trend/report.ts`: `RunReportInput.extraSections?: string[]`, rendered after the cards.

**Tests (A):** strength recompute at age (a pop-moment post scores higher at 5 days than at 9, and
leaves as `'moment-passed'` once its `pop_moment` gate fails past 7 days); stale cards kept;
admission with room, beating the weakest, not stronger, page full (evicts the page's weakest),
nightly limit, thumbs-up outside the cap; `admitCards` with a missing entry; `markUsed`;
`applyThumb` up / down / restore / unknown; `dontCopyFrom`; archive round trip in a temp dir; an
old store file loads with empty `cardPool` and `briefLog`; `renderPoolSection` and
`renderIdeatorSection` escape HTML and contain the brief title and every idea id.

## Builder B: the calls

`trend/llm.ts`: add `'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 }`;
`WEB_SEARCH_USD = 0.01` ($10 per 1,000 searches, platform pricing page, 2026-12-04);
`UsageLike.server_tool_use?: { web_search_requests?: number | null } | null`; `claudeCostUsd` adds
searches × `WEB_SEARCH_USD`.

`loop.ts` — `runToolLoop<T>(o): Promise<{ value: T; calls: ToolCallLog[]; stats: CallStats }>` with
`o = { create, model, system, tools, firstUser: Anthropic.ContentBlockParam[], runClientTool(name, input): Promise<{ content: Anthropic.ToolResultBlockParam['content']; isError: boolean; note: string }>, submitTool: string, validateSubmit(input: unknown): { ok: true; value: T } | { ok: false; errors: string[] }, searchBudget: number, maxTurns: number, maxTokens: number, effort?, tally?, capUsd?, label: string }`.

- Request: `{ model, max_tokens, system: cachedSystemText(system, RUN_CACHE_TTL), tools, messages, cache_control: { type: 'ephemeral' } }`
  (top-level automatic caching for the growing conversation; cast for SDK 0.65), plus
  `output_config: { effort }` only when set. No `thinking` field (adaptive is the default). **Never
  `output_config.format`**: it returns 400 alongside web search citations; answers come through the
  strict submit tool. The tools array never changes inside one loop.
- `assertUnderCap(tally, capUsd, label)` before every request; cost via `claudeCostUsd`; `addToTally`.
- `pause_turn` → append the assistant content as is and send again (no extra user text).
- `tool_use` → append the assistant content **unchanged** (thinking blocks included). Answer every
  client `tool_use` block in one user message, in order. The submit tool: valid → return; invalid →
  `is_error` result listing the problems (at most 2 invalid submits, then throw). When searches used
  ≥ `searchBudget`, append a text block after the results: "Your web searches for tonight are used
  up; finish without searching." When the next request is the last allowed, append: "This is your
  last turn: call <submitTool> now with what you have." Append fresh copies; never edit earlier
  messages.
- `end_turn` without a submit → append the content, then a user text "Call <submitTool> with your
  answer."
- `max_tokens` / `refusal` → throw. More than `maxTurns` requests → throw.
- `stats.searches` sums `usage.server_tool_use.web_search_requests`.

`lookups.ts` — `makeClientTools(a: { pool: PoolCard[]; sources: IdeatorSources; readImage?: ReadImage; rootDir: string }): { run(name, input); opened: string[] }`.
`open_card`: unknown id → error "No card <id> in tonight's pool."; past `MAX_OPEN_CARDS` → error;
else `[text cardText(card, { caption: true }), ...first MAX_IMAGES_PER_CARD images]` (read from
`rootDir/card.runDir/file`; an unreadable image is skipped and noted). `hub_lookup`: limit clamped
1–15, empty query → null, rows as `- title — detail (date) url`, none → "No rows.", a thrown
lookup → error "Lookup failed: …".

`validate.ts` — `validateIdeas(input, a: { poolIds: ReadonlySet<string>; seeded: boolean })`
→ `Idea[]` with ids `idea-1…` (3–5 ideas; `card_post_id` in the pool, or empty only when seeded →
null; non-empty text fields; tools non-empty; URLs http(s)). `validateCritic(raw, ideaIds, ruleKeys)`
(every idea exactly once across cuts and ranking; `rule` set iff reason is `rule`; winner =
ranking[0] or empty iff the ranking is empty) → `CriticResult` minus stats. `validateBrief(input,
a: { night; seed; idea: Idea })` (title ≤ 12 words; fact URLs http(s); non-empty idea, hook, CTA,
tools) → `Brief` with id `${night}-${idea.id}`.

`brainstorm.ts` — `brainstorm(o: IdeatorOptions & { searchBudget: number }): Promise<BrainstormResult>`:
system `buildBrainstormSystem()`; tools `[webSearchTool(searchBudget), OPEN_CARD_TOOL,
HUB_LOOKUP_TOOL, submitIdeasTool()]` (web search left out when the budget is 0); user
`renderBrainstormUser({ poolLines: pool.map(indexLine), dontCopyLines: dontCopy.slice(0, DONT_COPY_SHOWN).map(indexLine), searches, seed })`;
`MAX_BRAINSTORM_TURNS`; max_tokens 32000.

`critic.ts` — `critique(o: { create; model; ideas; pillars: PillarTitle[]; effort?; tally?; capUsd? }): Promise<CriticResult>`:
one request, system `buildCriticSystem()` (cached), user `renderCriticUser(pillars, ideas, PILLAR_TITLES_PER_PILLAR)`,
`output_config: { format: { type: 'json_schema', schema: criticOutputSchema() } }`; one retry with
the problems listed (as `interpretPost` does); max_tokens 16000.

`brief.ts` (run.ts passes `o.briefModel ?? BRIEF_MODEL_DEFAULT`, Opus: decision 18; the hook is defined once in prompts.ts `HOOK_SECTION`, with `lib/wild-card/copy/short-copy.ts`) — `writeBrief(o: { create; model; idea; card: PoolCard | null; night; seed; searchBudget; effort?; tally?; capUsd? }): Promise<BriefResult>`:
system `buildBriefSystem()`, tools `[webSearchTool(searchBudget), submitBriefTool()]` (web search
left out at 0), user `renderBriefUser({ idea, cardText: card ? cardText(card) : null, seed, searches })`,
`MAX_BRIEF_TURNS`, max_tokens 16000.

`run.ts` — `runIdeator(o: IdeatorOptions): Promise<IdeatorNight>`: brainstorm with
`min(BRAINSTORM_SEARCHES, total)`; pillar titles = `sources.pillarTitles(now, PILLAR_DAYS)` plus
`briefLog` entries from the last `PILLAR_DAYS` as pillar "Wild Card", state posted (a failed read is
noted in `failures` and the critic runs with what is left); critic; brief for the winner with the
searches left; when it doesn't stand, one more brief for the next idea in the ranking. `brief` is
the first that stands, else null. A `SpendCapError` propagates; any other error is caught into
`failures` and the night returns what it has. Pool changes (marking the card used) are the
runner's job, not this function's.

`hub-live.ts` — `liveIdeatorSources(a?: { q?: HubQuery; explainersQ?: Promise<HubQuery> }): IdeatorSources`.
SELECT-only SQL through the existing read helpers (lib/social-hub/db.ts `liveHubQuery`,
`explainersHubQuery`; lib/intake/read.ts `listStories`; field_notes.tips; reel_ai_drama.story_bank;
stories.pool series 'ai_trivia'; networking.events upcoming, status 'scheduled'). `pillarTitles`:
the hub's own loader (`readAll` + `buildDataset`, lib/social-hub/load.ts and dataset.ts) filtered to
the window: posts posted or published in the last 14 days, scheduled ones ahead, ideas still in a
pool; labels from `VERTICALS`. A source whose handle is missing (explainers env) throws a clear
error, which the lookup tool returns as "Lookup failed". The file holds no INSERT, UPDATE, DELETE,
SET, CREATE, ALTER, DROP or TRUNCATE.

`stub.ts` — `stubIdeatorCreate(): MessagesCreate` (brainstorm: turn 1 `open_card` on the first pool
id in the user message plus `hub_lookup` news, one billed search; turn 2 `submit_ideas` with 3 ideas
on pool ids, or empty ids when the pool is empty and the night is seeded; critic: one overlap cut, a
ranking of 2, a winner; brief: `submit_brief` that stands, one fact) and
`stubIdeatorSources(): IdeatorSources`. Requests are told apart by their tool names and
`output_config.format`.

**Tests (B):** a full stubbed `runIdeator` night; the loop's `pause_turn`, the budget note, the last
turn note, an invalid submit then a valid one, the turn cap; assistant content passed back
unchanged; every request carries the cached system and (tool calls) the top-level `cache_control`,
and the tools array is identical across turns; no request has `output_config.format` alongside
web search; cost includes the search fee; `SpendCapError` before a call over the cap; critic
validation failures (missing id, winner ≠ ranking[0], rule on a non-rule cut) and its retry; a
brief that doesn't stand → the next idea is tried once; seeded night with no card; open_card past
the limit and unknown id; hub_lookup failure → error result; `hub-live.ts` source contains no
write keywords.

## Lead: runners and docs

- `scripts/wild_card_trend.ts`: after rank, pool upkeep → `planAdmission` on tonight's main-lane
  passers → interpret only the admitted posts → `admitCards` → archive → store; stage `ideate`
  calls `runIdeator`, marks the brief's card used, logs the brief, writes `ideator.json`; the report
  gains the pool and ideator sections.
- `scripts/wild_card_ideator.ts`: the ideator alone (`--seed`, `--thumb-up`, `--thumb-down`,
  `--note`, `--rejudge`, `--searches`, `--cap-usd`, `--stub`).
- Docs: `interpret.md` (the pool replaces the 7-day reading and 30-day retention), `IDEA.md` rows 12
  and 33, `ideator.md` status.
