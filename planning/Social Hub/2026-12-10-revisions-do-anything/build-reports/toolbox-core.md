# Build report: toolbox core (D24, D25)

Status: DONE_WITH_CONCERNS (concerns at the end). Builder: toolbox core. Date: 2026-12-10.

## What was built

`lib/revisions/toolbox/` as TOOLBOX.md "Files" lists, plus the proof and unit tests. `createKit(adapter)` returns a
full `RevisionKit`; nothing in `kit.ts`, `agent.ts`, `engine.ts`, `worker.ts`, routes, UI or `lib/revisions/kits/` was
touched. `kits/explainers/video-kit.ts` still has its own `lazyKit` (a copy now lives in `create-kit.ts`).

## Files

New (all mine):

- `lib/revisions/toolbox/types.ts`: FieldDef, ElementDef, Change, Patch, Loaded, Engines, CaptionDef, PoolFn, TypeAdapter, Metered, MessagesCreate, FoundPhoto, PhotoFinder, ToolboxOptions, AnyAdapter, `isResult`.
- `lib/revisions/toolbox/results.ts`: ok, bad, notFound, failed, notFor, withSpent, clone, same, errText, dedupe, dedupeAside, `metered(meter)` (the ONE stop-latching wrapper; `.spent` is what it charged).
- `lib/revisions/toolbox/fields.ts`: `validate(value, def)` (kind/options/max), `findField(adapter, recipe, path)` (elements first, then `field()`), `nearPaths`, `elementOf`, `mediaOnPost` (finder exclusions), `viewOf` (RecipeView from `elements()`; a locked field with no limit shows "can't be set: <reason>" as its limit), `normPath`.
- `lib/revisions/toolbox/commit.ts`: `setValue` (set's whole check), `applyPatch` (each patch entry through the same check), `commit` (afterChange → guarded write(next, prev) → mirror ctx.post recipe + view), `guardOf`, `changeOf`, `working`, `recipeOf`, `paid` (runs a paid step: the meter's stop propagates, other throws become `failed` with the spend).
- `lib/revisions/toolbox/pools.ts`: `clampLimit` (1..50, default 12), `pickItem` (url exact/normalised or in the item's links; topic by shared words longer than two letters; else first; refusal copy), `wordsOf`, `normUrl`, `itemText`, `itemUrls`, `matchesQuery`.
- `lib/revisions/toolbox/prompts.ts`: the general writer's and designer's instructions (principles only, no examples).
- `lib/revisions/toolbox/engines/writer.ts`: `generalWriter`, `buildWriterRequest`, `readWriterReply`, `liveCreate` (lazy), `priceOf` (lib/stories/cost `priceCall`), `WRITER_MODEL = 'claude-sonnet-5-5'`, `WRITER_ESTIMATE_USD = 0.05`.
- `lib/revisions/toolbox/engines/designer.ts`: `generalDesigner`, `buildDesignRequest`, `designProblems`, `liveDesignDocs` (Helios design skill `explainers/design/helios-design-system/SKILL.md` + `brand/style.md`, read once), `DESIGN_ESTIMATE_USD = 0.12`, default canvas 1080x1350 (`rules.canvas` overrides).
- `lib/revisions/toolbox/engines/photo.ts`: `generalPhoto`, `suppliedPhoto` (same credit rules as carousels/common.ts), `liveFindPhoto` (lazy: `lib/photos/find` findPhotos + `livePhotoDeps` + `PHOTO_PROFILES.carousel`, budget charged to the meter), `PHOTO_ESTIMATE_USD = 0.3`.
- `lib/revisions/toolbox/tools/`: `set.ts`, `write.ts`, `find.ts`, `generate.ts`, `design.ts`, `swap_item.ts`, `browse.ts`, `arrange.ts`, `time.ts`, `voice.ts`, `score.ts`, plus `common.ts` (`partOf` target resolution, `estimateOf`) and `structure.ts` (`runStructural`, ARRANGE_OPS / TIME_OPS / SCORE_OPS).
- `lib/revisions/toolbox/create-kit.ts`: `createKit(adapter, opts?)`, `sharedTools`, `lazyKit` (copied from video-kit.ts).
- `lib/revisions/toolbox/index.ts`: the public surface.
- `tests/revisions-toolbox.test.ts` (11 tests), `tests/revisions-toolbox-wildcard.test.ts` (10 tests).

## The exported adapter and engine types (verbatim from `types.ts`)

```ts
/**
 * The meter as a paid step sees it. Once the message's meter has thrown (the ceiling), `stopped()` is true and every
 * further spend re-throws, so a paid dep can't keep paying. `spent` is what this wrapper charged.
 */
export type Metered = {
  spend(usd: number): void;
  stopped(): boolean;
  halt(): never;
  /** Re-throws the meter's stop, if it stopped. Call after a paid step. */
  check(): void;
  readonly spent: number;
};

/** One editable field of the post. The view the agent reads is these minus `get`/`apply` and the flags. */
export type FieldDef<R> = {
  /** As the agent writes it, e.g. `slides/s3/headline`. Stable within a post. */
  path: string;
  kind: FieldKind;
  /** Shown in the view; for `enum` (and any kind that lists them) the value must be one of these. */
  options?: string[];
  /** The human limit shown in the view ("≤ 60 characters"). */
  limit?: string;
  /** The machine limit for text, in characters, when there is one. */
  max?: number;
  /** What a change touches, for render. */
  what: TouchedWhat;
  /** The element id it belongs to. */
  element: string;
  /** A change can alter a fact: the engine fact-checks it. */
  facts?: boolean;
  /** The caption is built from it: an unlocked caption is rebuilt after it changes. */
  caption?: boolean;
  /** This field IS the caption's text: setting it locks the caption (a person's caption is never rebuilt over). */
  captionText?: boolean;
  /** This field is the element's custom design HTML: `design` writes it. */
  design?: boolean;
  /** A plain reason this field can't be set (a Real or AI? truth, an Instagram-sent frame). */
  locked?: string;
  get(r: R): unknown;
  /** Type-specific coercion and rules on the (already validated) value; mutates `r`. An error note, or null. */
  apply(r: R, value: unknown): string | null;
  /** The render-time cost a change to this field causes (a text on screen grade, an Explainers scene rebuild). */
  knockOnUsd?(value: unknown, r: R): number;
};

export type ElementDef<R> = { id: string; kind: string; label: string; fields: FieldDef<R>[] };

/** A change a tool made, before it is saved. */
export type Change<R> = {
  next: R;
  summary: string;
  touched: Touched[];
  setAside?: SetAside[];
  factsChanged?: boolean;
  spentUsd?: number;
  data?: unknown;
};

/** Field values an engine proposes. The shared layer pushes each one through `set`'s checks. */
export type Patch = { path: string; value: unknown }[];

/** What `load` returns: the post as stored. The view is built by the toolbox from `elements()`. */
export type Loaded<R> = { status: PostSnapshot['status']; recipe: R; files: string[] };

/** A refusal or failure from a type's own code: a `ToolResult`. */
export type Refusal = ToolResult;
export const isResult = (x: unknown): x is ToolResult => !!x && typeof x === 'object' && 'ok' in x && typeof (x as { ok: unknown }).ok === 'boolean';

/** The type's own generation code. Missing members fall back to the shared general engines (writer, photo, designer). */
export interface Engines<R> {
  writer?(ctx: KitCtx, i: { recipe: R; target: Target; brief: string; fields: FieldDef<R>[] }, m: Metered): Promise<{ patch: Patch; note?: string } | ToolResult>;
  photo?(
    ctx: KitCtx,
    i: { recipe: R; target: Target; query?: string; url?: string; attachment?: Attachment; exclude: ReadonlySet<string>; fields: FieldDef<R>[] },
    m: Metered,
  ): Promise<{ patch: Patch; setAside?: SetAside[] } | ToolResult>;
  media?(ctx: KitCtx, i: { recipe: R; target: Target; kind: 'image' | 'clip'; brief: string }, m: Metered): Promise<{ patch: Patch } | ToolResult>;
  designer?(ctx: KitCtx, i: { recipe: R; target: Target; brief: string; fields: FieldDef<R>[] }, m: Metered): Promise<{ patch: Patch } | ToolResult>;
  /**
   * swap_item: a different item for this post or this part of it. `item` is the pool entry the shared layer picked
   * (topic word overlap, or the link) when the type has an `items` pool.
   */
  remake?(
    ctx: KitCtx,
    i: { recipe: R; target: Target; topic?: string; url?: string; item?: unknown },
    m: Metered,
  ): Promise<{ patch: Patch } | { change: Change<R> } | { newPost: { summary: string; data?: unknown } } | ToolResult>;
}

export type PoolFn = (ctx: KitCtx, query: string | undefined, limit: number) => Promise<unknown[]>;

/** The caption, when the type has one built from its other words. */
export type CaptionDef<R> = {
  /** The caption's element id (default `caption`). */
  element?: string;
  get(r: R): { text: string; locked: boolean };
  set(r: R, text: string, locked: boolean): void;
  /** The caption the type's own code builds from the post as it is now. */
  rebuild(ctx: KitCtx, r: R): Promise<string> | string;
};

/**
 * Everything a type tells the toolbox. Exact names are binding (TOOLBOX.md); builders may add optional members,
 * never rename these.
 */
export interface TypeAdapter<R> {
  vertical: Vertical;
  label: string;
  stageTags: readonly string[];
  guide: RevisionKit['guide'];

  load(q: Query, refs: ActionTarget): Promise<Loaded<R> | null>;
  /** Guarded save (status, version, folder): re-reads inside for its guard. An error note, or null when saved. */
  write(ctx: KitCtx, next: R, prev: R): Promise<string | null>;
  /** Every element of the post with every editable field; also builds the RecipeView. */
  elements(r: R): ElementDef<R>[];
  /** Raw or dynamic paths not listed in `elements()`. */
  field?(r: R, path: string): FieldDef<R> | null;
  /** The element (and field) a target names, in the type's own id and path grammar. */
  resolveTarget(r: R, t: Target): { element: string; path?: string } | null;
  /** A plain reason this tool can't change the post now (Instagram-sent, folder gone, a blocker), or null. */
  guard?(ctx: KitCtx, r: R, tool: KitToolName): string | null;
  /** Downstream derivations after a change (rebuilt slide data, counts, tiles). Mutates `next`; returns extra touched. */
  afterChange?(ctx: KitCtx, next: R, prev: R, touched: Touched[]): Promise<Touched[] | void> | Touched[] | void;
  caption?: CaptionDef<R>;

  // What RevisionKit needs and the type owns.
  snapshot: RevisionKit['snapshot'];
  restore: RevisionKit['restore'];
  render: RevisionKit['render'];
  view: RevisionKit['view'];
  factCheck: RevisionKit['factCheck'];
  typeChecks: RevisionKit['typeChecks'];
  unschedule: RevisionKit['unschedule'];

  // The type's own structural tools (the shared layer validates the op vocabulary and min/max only).
  arrange?(ctx: KitCtx, r: R, args: ArgsOf<'arrange'>): Promise<Change<R> | ToolResult>;
  time?(ctx: KitCtx, r: R, args: ArgsOf<'time'>): Promise<Change<R> | ToolResult>;
  /** Two-phase writes allowed (save the words, then record): the adapter saves itself; the toolbox re-reads after. */
  voice?(ctx: KitCtx, r: R, args: ArgsOf<'voice'>): Promise<ToolResult>;
  score?(ctx: KitCtx, r: R, args: ArgsOf<'score'>): Promise<Change<R> | ToolResult>;

  pools?: Partial<Record<BrowsePool, PoolFn>>;
  engines?: Engines<R>;
  /** Photo URLs the finder must not reuse beyond those on the post (the 20-day published ledger). */
  heldPhotos?(ctx: KitCtx): Promise<ReadonlySet<string>>;
  estimates?: Partial<{ [T in KitToolName]: (args: ArgsOf<T>, post: LoadedPost) => number }>;
  /** Escape hatch: a whole tool replaced. Each use needs a one-line why next to it. */
  overrides?: Partial<RevisionKit['tools']>;
  /** Tools this type doesn't have even though a shared general engine exists (e.g. a type with no photos: `find`). */
  without?: readonly KitToolName[];
  rules?: {
    minElements?: number;
    maxElements?: number;
    /** What min/max count (default: every element `elements()` lists). */
    count?(r: R): number;
    /** The plain name of what is counted ("slides"). */
    unit?: string;
    /** Size of a designed element for the general designer (default 1080x1350). */
    canvas?: { w: number; h: number };
  };
}

/** The general engines' outside calls; tests inject stubs, live ones are built lazily on first use. */
export type MessagesCreate = (params: import('@anthropic-ai/sdk').default.MessageCreateParamsNonStreaming) => Promise<import('@anthropic-ai/sdk').default.Message>;

/** A found photo, the shape the hub's finders hand back (lib/stories/render/types Photo). */
export type FoundPhoto = { src: string; credit: string; kind?: string; focus?: { x: number; y: number }; licence?: string };

/** The general photo finder: one photo for a need, never one in `exclude`. Charges `m` as it pays. */
export type PhotoFinder = (
  need: { headline: string; copy: string; query: string; storyUrls: string[] },
  exclude: ReadonlySet<string>,
  m: Metered,
) => Promise<FoundPhoto | null>;

export type ToolboxOptions = {
  /** The Messages call the general writer and designer use (default: the live client, built on first use). */
  create?: MessagesCreate;
  /** The general photo finder (default: the hub's shared finder, lib/photos, built on first use). */
  findPhoto?: PhotoFinder;
  /** The design documents the general designer reads (default: the Helios design skill and brand/style.md). */
  designDocs?: () => Promise<string>;
};
```

## What I changed from TOOLBOX.md, and why

Only additions (optional members, or an input field an engine may ignore); no binding name was renamed.

1. `load` returns `Loaded<R> = { status, recipe: R, files }`, not a full `LoadedPost`: the view is always built by the toolbox from `elements()` (task brief: read_post's RecipeView comes from `elements()`), so there is one source for it.
2. FieldDef optional members: `captionText` (this field IS the caption text: setting it locks the caption) and `design` (this field is the element's custom design HTML; `design` and the general designer write it). TOOLBOX had no way for the shared layer to know either.
3. CaptionDef optional `element` (default `caption`), for the touched entry when the caption is rebuilt. Unlocking the caption (any field that turns `locked` from true to false) also rebuilds it, as AE/FN do today.
4. Engine inputs: `photo` and `designer` also receive `fields` (the target element's FieldDefs) so the general engines know which field is the photo / design and which words to use; `remake` also receives `item` (the pool entry the shared layer picked). `writer` may return `note`. Type engines can ignore these.
5. Adapter optional members: `heldPhotos(ctx)` (the 20-day ledger for the finder's exclusion set), `without` (tools a type does not have even though a general engine exists, e.g. a type with no photos drops `find`; the key is absent, so coverage stays honest), `rules.count` / `rules.unit` (what min/max count, and its plain name), `rules.canvas` (the general designer's size).
6. `createKit(adapter, opts?)`: a second argument `ToolboxOptions { create?, findPhoto?, designDocs? }` injects the general engines' outside calls (tests stub them; live ones are built lazily on first use).
7. "Already that value" is `bad_args` (the stories `setTool` convention). The video family's `setField` returns `failed` for it today; inside a patch, a value already there is skipped (as `applyPatch` in video-kit does).
8. `estimates` is typed per tool (`(args: ArgsOf<T>, post) => number`). Defaults when a type gives none: general writer 0.05, general designer 0.12, general finder 0.30 (0 for a given url/attachment), every type-owned engine 0 (so a family builder must carry its kit's estimates over, or the $2 OK and "cost first" checks stop applying to that step).
9. A set's estimate is the field's `knockOnUsd(value, recipe)` when it has one, else `estimates.set`, else 0.
10. Structural tools (`arrange`, `time`, `score`) do not catch a throw from the type's method: the agent restores the snapshot and reports `failed`, and a meter ceiling reaches the engine unchanged. `voice` re-reads the post after the type's two-phase write and mirrors it.
11. `render` re-loads the post after the adapter's render and mirrors it onto ctx.post (new files, derived values), as video-kit does.

## How a kit migrates (recipe for the family builders)

1. Recipe: keep the type's recipe type `R` and its id/path grammar (D25.4: element ids and paths stay, they are in agent history, snapshots and touched lists).
2. `load`/`write`: `load` returns `{ status, recipe, files }` from the type's read; `write(ctx, next, prev)` is the type's guarded save (status, render_version, caption_locked column, tip statuses, folder), returning an error note or null. Move the old `mutate`/`change` closure's save here. It must re-read for its own guard (D25.1): the tools work on `ctx.post.recipe`.
3. `elements(r)`: turn the kit's view builder and private defs (CAR `SLIDE_SPECS`, AE/FN `Def`, stories `FieldDef`, video `buildView` + `factPath`/`touchedOf`) into `ElementDef[]` with FieldDefs carrying `what`, `element`, `facts`, `caption`, `captionText`, `design`, `locked`, `max`, `get`, `apply`. `apply` keeps the type's own coercion and rules (photo id must be in the pool, the spread partner, `fits()`); return a note to refuse. Raw/dynamic paths (`frames/<n>/copy/...`, `voice/pronounce/<word>`, `captions/overrides/<id>`) go in `field(r, path)`.
4. `resolveTarget(r, t)`: the kit's existing resolver (`slideOfTarget`, `targetElement`/`parsePath`, `frameOf`, `sceneOf`, `storyOf`).
5. Downstream rebuilds that ran inside `set` (LFD afterStory, MD deriveDownstream, CAR mirrorToDraft, TRV payload sync) go in `afterChange(ctx, next, prev, touched)`; return extra touched. The caption builder goes in `caption.rebuild`.
6. Guards (IG-sent frames, folder gone, TOS blocker, status) go in `guard(ctx, r, tool)`.
7. Engines: wrap each deps call so it returns a patch over the kit's own paths (`{ patch: [{ path, value }] }`), never a direct write. Writer → `engines.writer`; finder → `engines.photo` (receives url/attachment/exclude); media maker → `engines.media`; designer → `engines.designer`; swap → `engines.remake` (`patch`, `change`, or `newPost` for CAR's new run). Leave out an engine to get the general one; list a tool in `without` to have none.
8. `arrange`/`time`/`voice`/`score`: move the kit's function onto the adapter as `(ctx, r, args) => Change | ToolResult` (r is already a working clone; return `{ next: r, summary, touched, setAside? }`). Op validation and min/max set-asides are shared; keep type-specific op refusals.
9. `pools`: each browse branch becomes one `PoolFn(ctx, query, limit)`; a pool the type doesn't have is simply absent. `items` also feeds swap_item's pick.
10. Move the kit's cost constants into `estimates` (and `knockOnUsd` on the fields whose change costs at render).
11. `snapshot`, `restore`, `render`, `view`, `factCheck`, `typeChecks`, `unschedule`: pass the existing ones through unchanged.
12. Export `createKit(adapter)` (or `lazyKit(..., async () => createKit(await buildAdapter()))` when building it needs live deps) under the kit's existing export name. Use `overrides` only for a tool that truly can't be expressed, with a one-line why.
13. Run the kit's existing tests; a test may change only where it reached into a moved private helper.

## Proof

`tests/revisions-toolbox-wildcard.test.ts` defines a Wildcard-shaped type in the test (source Instagram post → Helios remake slides with headline, body, photo, design HTML; a caption built from the headlines). Its only engine is `remake`. It is registered under the `carousels` vertical because `revisions.requests.vertical` has a CHECK constraint (no `wildcard` value yet).

- Through `createKit`: set (validation, locked source, already-that-value, caption rebuild/lock/unlock, mirror), write (general writer: cached request shape, an over-limit headline refused by set so nothing is written, then a good patch lands; a path outside the part is dropped), find (general finder with exclusions; an attachment first with its credit, no finder call), design (general designer patches the design field; no design field means not_for_this_type), swap_item (pool pick by topic and by link with a whole-recipe `change`; a slide re-visualized as a `patch`; refusal copy), browse (pool + N/A), arrange (type's own; min set-aside; bad op; type refusal), the guard, a failed save.
- Through `runAgentMessage` with a scripted client: read_post, browse ×2, set, cost, write, find, design, swap_item, arrange, generate (absent → not_for_this_type), report refused before render/type_checks/look, then render, type_checks, look, report → `applied`; the snapshot equals the post before; Undo restores recipe and files exactly. Second test: a $2.52 estimate waits for the OK with the free change kept, the OK resumes it, and a set that fails the fact check is rolled back.
- Coverage: the Wildcard kit (with arrange) covers every leaf of a slide post (`TYPE_LEAVES.carousels`) and `kitCoverageGaps` agrees; without arrange the only gap is 4.1.

## Tests

- `npx tsc --noEmit -p .`: clean.
- `tests/revisions-toolbox.test.ts`: 11/11 pass. `tests/revisions-toolbox-wildcard.test.ts`: 10/10 pass.
- `npx tsx --test --test-force-exit tests/revisions-*.test.ts`: 529 tests, 529 pass, 0 fail (508 before + the 21 new ones; no new failures).
  (baseline before my work: 508 tests, 508 pass, 0 fail).

## Concerns / needs from others

- Wildcard has no `Vertical`: `lib/social-hub/types.ts` `Vertical`, `coverage.ts` `TYPE_LEAVES`, `labels.ts` and the `revisions.requests.vertical` CHECK (db/revisions_schema.sql) need a `wildcard` value before a real Wildcard kit can register. Core owns those.
- The general photo finder uses the `carousel` photo profile (1080x1350 slide sizes); a 9:16 type should bring its own `engines.photo` or a profile option should be added.
- Default estimate for a type-owned engine is 0. Family builders must move each kit's cost constants into `estimates`, or the agent will not require `cost` before those steps.
- The live general writer, designer and finder have never been called (CLAUDE.md Rule 1): their real output is verified only by a person running the built product.
- The impeccable design hook flagged hex colours in the two test files; they are stub designer output and test values, not UI, so they were left as they are.
