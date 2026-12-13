/**
 * The shared toolbox (D24, TOOLBOX.md): one set of tools every content type taps into. A type writes an
 * adapter (how to read, check, save, draw and show its post, and what its parts and fields are) and, where it
 * has them, its own engines; `createKit(adapter)` turns that into the `RevisionKit` the agent already calls.
 * This file holds only types and tiny helpers.
 */
import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Query } from '@/lib/social/store/pg';

import type {
  ArgsOf,
  Attachment,
  BrowsePool,
  CostPlan,
  FieldKind,
  KitCtx,
  KitToolName,
  LoadedPost,
  RevisionKit,
  SetAside,
  Target,
  ToolResult,
  Touched,
  TouchedWhat,
} from '../kit';
import type { PostSnapshot, Vertical } from '../types';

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
  knockOnUsd?(value: unknown, r: R, plan?: CostPlan): number;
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
  /** What one `factCheck` of this type really costs (RevisionKit.factCheckUsd). */
  factCheckUsd?: number;
  /** False when the type's swap never changes a checked fact (it starts a new post, or the item was checked when made). */
  swapChecksFacts?: boolean;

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
  estimates?: Partial<{ [T in KitToolName]: (args: ArgsOf<T>, post: LoadedPost, plan?: CostPlan) => number }>;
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
