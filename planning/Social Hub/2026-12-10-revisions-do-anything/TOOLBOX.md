# The shared toolbox (D24): one set of tools every content type taps into

Tommy, 2026-12-10: "these tool sets should be content-type-wide. It shouldn't be a specific set of
tools for each content type, but rather one larger set of tools that each content type can tap into,
including new content types that we have not quite wired in yet." Wildcard (Lucas, in progress) is a
full content type: it takes a trendy Instagram post and re-visualizes it as a Helios post.

Source of truth after the build is the code in `lib/revisions/toolbox/`. This file is the contract the
builders work from. The research behind it: the ten kits are four families (slide rows: Carousels,
Last Few Days, AI Events, Field Notes; stories sets: Morning Download, AI Trivia, Real or AI; the
text on screen reel; video folders: Explainers, AI Drama). The video family already works this way
(`kits/explainers/video-kit.ts` `VideoSpec`), so it is the template.

## What changes and what doesn't

- `RevisionKit` (lib/revisions/kit.ts), the agent (agent.ts), the engine, worker, routes and box do
  NOT change. The toolbox produces a `RevisionKit`: `createKit(adapter)`.
- Each type stops writing tools. It writes an **adapter** (how to read, check, save, draw and show its
  post, and what its parts and fields are) and, where it has them, **engines** (its own writer, photo
  finder, designer, media maker, remake step). The shared tools do the rest.
- A type with no engine for a step gets the shared **general engine** for it (below), so a new type
  (Wildcard) works on every tool the day its adapter exists.
- Behaviour stays the same for the ten types: their existing kit tests are the bar. A test may change
  only where it reached into a kit-private helper that moved; its assertion about behaviour stays.

## Files

```
lib/revisions/toolbox/
  types.ts        FieldDef, ElementDef, TypeAdapter, Engines, Patch, Change (exports only types + tiny helpers)
  results.ts      ok/bad/notFound/failed/notFor builders, clone, same, errText, metered(meter) (ONE copy);
                  canon/sameStored/STALE_NOTE/staleNote: the one stale-overwrite guard every adapter write calls
  fields.ts       validate(value, FieldDef) by kind/options/limit; findField(adapter, recipe, path)
  commit.ts       the one change path: guard -> clone -> apply -> afterChange -> write(next, prev) -> mirror ctx.post
  tools/          one file per shared tool: set, arrange, time, write, find, generate, voice, score, design, swap_item, browse
  engines/        shared general engines: writer.ts, designer.ts, photo.ts (live clients lazy; tests stub)
  pools.ts        topic/url pick (word overlap > 2 letters, or every word; url exact or linked), limit clamp
  create-kit.ts   createKit(adapter): RevisionKit; notForTool; realTools; lazyKit(…, shape, build)
  index.ts
```

## The adapter (exact names; builders may add optional members, never rename these)

The exported types, verbatim from the code, are at the end of this file (§Exported types). In short: a
type gives `load`/`write` (its save re-reads and calls `staleNote`), `elements` (every field as a
`FieldDef`), `resolveTarget`, the RevisionKit members it owns (snapshot, restore, render, view, checks,
unschedule), its structural tools (`arrange`, `time`, `voice`, `score`), `pools`, `engines`,
`estimates`, `notFor` reasons and `rules`. Everything else is shared.

What a field can say for itself (so no type replaces `set`):

- `accepts: 'json'`: a list, object, number or true/false reaches `apply` as it is (hashtag lists,
  sources, the text plate, a raw frame copy key); a string is still checked by `kind`.
- `clearable`: null or '' reaches `apply` as null whatever the kind (a volume or cover frame back to
  the house setting, a raw key deleted).
- `check(ctx, r, value)`: an async check that needs the database (the Field Notes photo must be in the
  pool). A string refuses as bad_args; a ToolResult refuses as it is.
- `asides(r, value)`: the house rules the new value sets aside (word range, 3–5 hashtags, a non-cut
  transition), reported by `set` and by every engine patch through it.
- `note`: said in set's summary ("shown after render").
- `apply` may be async.

Every engine result that edits the post is a **patch**, and the shared layer pushes each entry
through the same field validation as `set` (the video family's `applyPatch`). One validation path:
an engine can never write something `set` would refuse. An engine returns `Made`: the patch, plus
`setAside` (house rules it bent on purpose, e.g. a writer's over-long line), `data` (for the agent,
e.g. the photo id picked) and `note` (added to the summary).

## The shared tools

| Tool | Shared layer does | Type supplies |
|---|---|---|
| set | guard (with the args), find field (elements, then `field()`), `locked` refusal, `clearable`, validate kind/options/max (`accepts: 'json'` passes non-strings), `check`, already-that-value refusal, `apply`, `asides`, caption rebuild if `caption` and unlocked, caption field set => locked, touched/facts from the def, commit | FieldDefs |
| write | brief required, target resolve (`defaultTarget` when none), text fields in target, metering, patch -> set path, factsChanged, engine setAside/data/note | `engines.writer`, else general writer |
| find | supplied url/attachment first (credit kept, set-aside note), exclusion set, patch | `engines.photo`, else general photo finder |
| generate | brief required unless `rules.briefOptional`, kind, metering, patch | `engines.media`; none => not for this type |
| design | brief required unless `rules.briefOptional`, target (`defaultTarget`), patch (design field), set-aside "template's fixed design" unless `rules.designAside: false` | `engines.designer`, else general designer |
| swap_item | `pools.pickItem` if the type picks; else the shared pick over `items` (best word overlap or `rules.itemMatch: 'all'`, `pools.itemText`, the link), refusal copy in the type's `itemUnit` (no "ask for a link" when `itemsTakeLinks: false`), patch/change/new-post variants | `engines.remake` + `pools` |
| browse | limit clamp (`rules.browseLimit`/`browseMax`, default 12/50), pool dispatch, `notFor.browse` for a missing pool | `pools` |
| arrange, time, voice, score | op vocabulary, min/max set-aside, commit; `time remove` needs no `at_ms` | adapter method; absent => not for this type |

A tool is "not for this type" automatically when the type supplies nothing for it: no more no-op
objects. With `notFor[tool]` it answers in the type's own words ("AI Events slides are stills; there is
no timeline."); those tools carry `notForThisType` and coverage does not count them.
`coverage.ts` TYPE_LEAVES stays the checked list of what each type must answer.

## Safety rules (toolbox pass, 2026-12-10)

- **No stale overwrite.** Every adapter's `write(ctx, next, prev)` re-reads the post and calls
  `staleNote(stored, prev)` (key-order-insensitive). If the post moved since the tools read it (a hub
  edit mid-message), nothing is written and the tool fails with STALE_NOTE: "This post changed while I
  was working on it; nothing was saved. Ask again." A type passes both sides through the same
  projection only for what its own save derives (TOS: the song-pick id; LFD: the caption lock flag;
  FN: tip statuses). The video family compares with what its last save in this process stored (its
  files re-derive the clock, anchors and ids on read), and its voice maker registers the files it
  wrote before the save.
- **A lazy kit is never priced $0.** `lazyKit(vertical, label, stageTags, guide, shape, build)`:
  an estimate asked before the kit is built throws; the agent awaits `kit.ready()` before the first
  load. Tests price a fresh lazy kit after `ready()`.
- **A lazy kit shows only the tools it has.** `shape.tools` is the real list (plus `shape.notFor`
  reasons); a coverage test checks every lazy kit's declared tools against `realTools(await
  kit.built())`.
- **Overrides:** none are left in the ten kits. `adapter.overrides` stays as the escape hatch; a use
  needs a one-line why next to it.

## Shared general engines (fallbacks)

- **writer**: one Claude call (Sonnet 5.5, the revisions writer price) with the shared writer
  instructions + the type's guide (`steps`, `rules`, `fields`) + the target's fields and limits, in a
  cached system prompt (tools → system → messages; cache_control on the last stable block, never on
  the per-request suffix). Returns JSON `{patch}` over the target's text fields only.
- **designer**: the hub design system path the stories/carousel designers already use (brand tokens,
  Helios design skill text in the cached system block), returns HTML for the element's design field.
- **photo**: the existing hub finder chain (`lib/photos` / the carousels finder) behind one function;
  licence/credit kept.
- Live clients are built lazily on first use (`lazyKit` rule: importing a kit opens nothing). Tests
  inject stubs; no test calls a model (CLAUDE.md Rule 1).

## Proof: a Wildcard-shaped test type

`tests/revisions-toolbox-wildcard.test.ts` defines, in the test, a type shaped like Wildcard: a source
Instagram post (url, its slides' text and images), a Helios remake of N slides (headline, body, photo,
design html) and a caption. Its adapter is small (in-memory store); it supplies ONE engine of its own,
`remake` (re-visualize the source post), and nothing else. With stubbed model calls the test drives
every tool through `createKit` and the real agent loop (`runAgentMessage` with a scripted client):
set, write (general writer), find (general photo), design (general designer), swap_item (its remake),
arrange (refused cleanly or done if the adapter gives arrange), browse, and the guards (snapshot,
$2 OK, render/look before report, undo). Plus the coverage check passes for it.

## Rulings (recorded in PLAN.md as D25)

1. State: the video family's model wins: tools work on `ctx.post.recipe`, `write(next, prev)` re-reads
   inside for its guard, the result is mirrored onto `ctx.post` (recipe + view) so the next tool sees it.
2. Step by step means per family with tests green after each, not one tool across all ten at once;
   both are incremental, per family keeps each builder in its own files.
3. Engines return patches only (no free writes), so `set` validation is the single gate.
4. Element ids and path grammar stay per type (`resolveTarget`); they are in agent history, snapshots
   and touched lists, so normalising them would break undo.
5. Costs stay per type (`estimates`, engine prices); the shared layer adds nothing but the fact-check step.

## Exported types (verbatim from lib/revisions/toolbox, 2026-12-10)

`types.ts`:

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
  /**
   * `'json'`: a value that is not a string (an object, a list, a number, true/false) reaches `apply` as it is (span
   * lists, hashtag lists, chart data, the plate, a raw frame copy key); a string is still checked by `kind`.
   */
  accepts?: 'json';
  /** null or '' reaches `apply` as null, whatever the kind: it clears to the house default (or deletes a raw key). */
  clearable?: boolean;
  /** Said in set's summary after this field changes ("shown after render"). */
  note?: string;
  get(r: R): unknown;
  /** Type-specific coercion and rules on the (already validated) value; mutates `r`. An error note, or null. */
  apply(r: R, value: unknown): string | null | Promise<string | null>;
  /**
   * A check that needs the database or the message (the Field Notes photo must be in the pool), run before `apply`.
   * A note refuses with bad_args; a ToolResult refuses as it is (e.g. not_found).
   */
  check?(ctx: KitCtx, r: R, value: unknown): Promise<string | ToolResult | null>;
  /** The house rules this value sets aside (D16), read after `apply` on the changed recipe: kept by set and by patches. */
  asides?(r: R, value: unknown): SetAside[];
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

/**
 * What an engine that edits the post hands back: field values (each through `set`'s checks), plus the house rules it
 * set aside on purpose and anything the agent should see (`data`). `note` is added to the tool's summary.
 */
export type Made = { patch: Patch; setAside?: SetAside[]; data?: unknown; note?: string };

/** The type's own generation code. Missing members fall back to the shared general engines (writer, photo, designer). */
export interface Engines<R> {
  writer?(ctx: KitCtx, i: { recipe: R; target: Target; brief: string; fields: FieldDef<R>[] }, m: Metered): Promise<Made | ToolResult>;
  photo?(
    ctx: KitCtx,
    i: { recipe: R; target: Target; query?: string; url?: string; attachment?: Attachment; exclude: ReadonlySet<string>; fields: FieldDef<R>[] },
    m: Metered,
  ): Promise<Made | ToolResult>;
  media?(ctx: KitCtx, i: { recipe: R; target: Target; kind: 'image' | 'clip'; brief: string }, m: Metered): Promise<Made | ToolResult>;
  designer?(ctx: KitCtx, i: { recipe: R; target: Target; brief: string; fields: FieldDef<R>[] }, m: Metered): Promise<Made | ToolResult>;
  /**
   * swap_item: a different item for this post or this part of it. `item` is the pool entry the shared layer picked
   * (topic word overlap, or the link) when the type has an `items` pool.
   */
  remake?(
    ctx: KitCtx,
    i: { recipe: R; target: Target; topic?: string; url?: string; item?: unknown },
    m: Metered,
  ): Promise<Made | { change: Change<R> } | { newPost: { summary: string; data?: unknown; touched?: Touched[] } } | ToolResult>;
}

export type PoolFn = (ctx: KitCtx, query: string | undefined, limit: number) => Promise<unknown[]>;

/** The pools `browse` lists, plus how swap_item picks from `items`. */
export type Pools<R> = Partial<Record<BrowsePool, PoolFn>> & {
  /** The words of an item swap_item matches a topic against (default: its title-like fields). */
  itemText?(item: unknown): string;
  /**
   * The type picks the item itself (instead of the shared topic/link pick over `items`): `{ item }` goes to the
   * remake, `{}` lets the remake decide, a ToolResult refuses.
   */
  pickItem?(ctx: KitCtx, r: R, target: Target, args: ArgsOf<'swap_item'>): Promise<{ item?: unknown } | ToolResult>;
};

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
  guard?(ctx: KitCtx, r: R, tool: KitToolName, args: unknown): string | null | Promise<string | null>;
  /** The target a tool uses when the agent gives none (text on screen: write the words, find the scene). */
  defaultTarget?(tool: KitToolName, r: R): Target | null;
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

  pools?: Pools<R>;
  engines?: Engines<R>;
  /** Photo URLs the finder must not reuse beyond those on the post (the 20-day published ledger). */
  heldPhotos?(ctx: KitCtx): Promise<ReadonlySet<string>>;
  estimates?: Partial<{ [T in KitToolName]: (args: ArgsOf<T>, post: LoadedPost) => number }>;
  /** Escape hatch: a whole tool replaced. Each use needs a one-line why next to it. */
  overrides?: Partial<RevisionKit['tools']>;
  /** Tools this type doesn't have even though a shared general engine exists (e.g. a type with no photos: `find`). */
  without?: readonly KitToolName[];
  /**
   * The type's own plain reason for a tool it doesn't have ("AI Events slides are stills; there is no timeline."): the
   * kit answers not_for_this_type with it instead of the generic note. Coverage does not count these tools. `browse`'s
   * reason is said for a pool the type doesn't have.
   */
  notFor?: Partial<Record<KitToolName, string>>;
  rules?: {
    minElements?: number;
    maxElements?: number;
    /** What min/max count (default: every element `elements()` lists). */
    count?(r: R): number;
    /** The plain name of what is counted ("slides"). */
    unit?: string;
    /** Size of a designed element for the general designer (default 1080x1350). */
    canvas?: { w: number; h: number };
    /** `design` sets aside "the template's fixed design" (default true). */
    designAside?: boolean;
    /** Tools that run without a brief (text on screen generate re-draws the same scene). */
    briefOptional?: readonly KitToolName[];
    /** browse's default and largest number of results (default 12 and 50). */
    browseLimit?: number;
    browseMax?: number;
    /** The plain name of a swap_item pool entry ("story", "question") for its refusals. */
    itemUnit?: string;
    /** A link the person gives can be swapped in (default true); false keeps "ask for a link" out of the refusals. */
    itemsTakeLinks?: boolean;
    /** How a swap topic matches an item: `best` word overlap (default) or `all` (every word of the topic, in pool order). */
    itemMatch?: 'best' | 'all';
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

/** The adapter seen without its recipe type (inside the shared tools). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyAdapter = TypeAdapter<any>;
```

`create-kit.ts` (signatures):

```ts
export function notForTool(reason: string): ToolImpl<never> & { notForThisType: string } { … }
export const realTools = (kit: Pick<RevisionKit, 'tools'>): KitToolName[] =>
  (KIT_TOOLS as readonly KitToolName[]).filter((t) => kit.tools[t] && !kit.tools[t]!.notForThisType);

/** What a lazy kit declares before it is built: the tools it really has, and its own reasons for the ones it lacks. */
export type LazyShape = { tools: readonly KitToolName[]; notFor?: Partial<Record<KitToolName, string>> };

/** A lazily built kit: `built()` is the real kit (tests check its tools against the declared shape). */
export type LazyKit = RevisionKit & { ready(): Promise<void>; built(): Promise<RevisionKit> };

/**
 * A kit whose members build the real one on first call, so the registry can import it eagerly without opening a
 * database or loading a client. Its `tools` are the declared shape only (coverage sees real gaps: a tool the type
 * lacks is absent, or answers with the type's own reason). Estimates are synchronous, so they need the built kit:
 * `ready()` builds it (the agent awaits it before anything else, and `load` builds it too). An estimate asked
 * before that throws rather than say $0 for a paid step.
 */
export function lazyKit(vertical: RevisionKit['vertical'], label: string, stageTags: readonly string[], guide: RevisionKit['guide'], shape: LazyShape, build: () => Promise<RevisionKit>): LazyKit { … }
```

`results.ts` (the stale guard):

```ts
/** JSON with object keys sorted (jsonb hands keys back in its own order), so a re-read compares by value. */
export function canon(v: unknown): string {
  return JSON.stringify(v ?? null, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
}
/** Same value, whatever the key order. */
export const sameStored = (a: unknown, b: unknown): boolean => canon(a) === canon(b);

/** What a write says when the stored post moved under the tools (D25.1): someone edited it in the hub mid-message. */
export const STALE_NOTE = 'This post changed while I was working on it; nothing was saved. Ask again.';

/**
 * The stale-overwrite guard every adapter's `write(ctx, next, prev)` calls on its own re-read (D25.1): the tools
 * worked from `prev`, so if the stored post is no longer `prev` (key order aside), nothing is written. Returns
 * STALE_NOTE, or null when it is safe to write. `stored` and `prev` are the recipe as `load` builds it (a type may
 * pass both through the same projection to leave out what its save derives elsewhere).
 */
export const staleNote = (stored: unknown, prev: unknown): string | null => (sameStored(stored, prev) ? null : STALE_NOTE);
```
