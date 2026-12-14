/**
 * Revisions that do anything: the shared contract every content type's kit plugs into.
 * Spec: planning/Social Hub/2026-12-10-revisions-do-anything/CONTRACT.md (§4).
 *
 * The agent (lib/revisions/agent.ts) calls the shared tools (lib/revisions/tools/schemas.ts). The engine
 * implements the Look, Check and Talk tools on top of the kit (the before/after check runs inside render); each kit implements the Change and Make
 * tools plus `browse` for its own type. Tool names and argument shapes never vary by type.
 */
import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { Query } from '@/lib/social/store/pg';

import type { CostMeter, ErrorCategory, PostSnapshot, Vertical } from './types';

/** Every shared tool, in the fixed order the tools array is sent. */
export const TOOL_NAMES = [
  // A. Look
  'read_post',
  'read_guide',
  'view',
  'browse',
  // B. Change what exists (never calls a model)
  'set',
  'arrange',
  'time',
  // C. Make something new (runs the type's own generation code)
  'write',
  'find',
  'generate',
  'voice',
  'score',
  'design',
  'edit_html',
  'swap_item',
  // D. Check
  'fact_check',
  'type_checks',
  'render',
  // E. Talk to the person
  'cost',
  'ask',
  'report',
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

/** Tools each kit implements. The rest are implemented once by the engine on top of the kit. */
export const KIT_TOOLS = ['browse', 'set', 'arrange', 'time', 'write', 'find', 'generate', 'voice', 'score', 'design', 'edit_html', 'swap_item'] as const;
export type KitToolName = (typeof KIT_TOOLS)[number];

/** Change and Make tools: the first of these in a message triggers the snapshot. */
export const CHANGING_TOOLS: readonly KitToolName[] = ['set', 'arrange', 'time', 'write', 'find', 'generate', 'voice', 'score', 'design', 'edit_html', 'swap_item'];

/** A field, a whole element (slide, scene, caption, cover, music…), or a moment in a video. */
export type Target = { path?: string; element?: string; at_ms?: number };

export type GuideSection = 'steps' | 'design' | 'rules' | 'fields' | 'hub_design';
export type BrowsePool = 'photos' | 'items' | 'music' | 'sfx' | 'voices';

export type ToolArgs = {
  read_post: Record<string, never>;
  read_guide: { section: GuideSection };
  view: { target?: Target; at_ms?: number };
  browse: { pool: BrowsePool; query?: string; limit?: number };
  set: { path: string; value: unknown };
  /** `because`: the person's words asking for it, quoted from this message (required to add or remove an element; agent.ts structureRefusal). */
  arrange: { op: 'add' | 'remove' | 'move' | 'split' | 'merge' | 'duplicate' | 'cover'; target: Target; to?: number; kind?: string; because?: string };
  time: { op: 'place' | 'move' | 'remove'; what: string; at_ms: number; end_ms?: number };
  write: { target: Target; brief: string };
  find: { target: Target; query?: string; url?: string; attachment_id?: string };
  generate: { target: Target; kind: 'image' | 'clip'; brief: string };
  voice: { target: Target; text?: string; voice?: string; speed?: number; pause_ms?: number; say_as?: string };
  score: { op: 'music' | 'sfx' | 'mix'; target?: Target; pick?: string; query?: string; level_db?: number };
  design: { target: Target; brief: string };
  /** Exactly one of `html` (the new HTML as is, free) and `brief` (the designer changes it). `fresh`: redraw from the brief without the current HTML. */
  edit_html: { target: Target; html?: string; brief?: string; fresh?: boolean };
  swap_item: { target: Target; topic?: string; url?: string; because?: string };
  fact_check: { targets?: Target[] };
  type_checks: Record<string, never>;
  render: Record<string, never>;
  cost: { steps: { tool: string; args: Record<string, unknown> }[] };
  ask: { question: string; target: Target; choices: [string, string] };
  report: { changes: ReportedChange[] };
};
export type ArgsOf<T extends ToolName> = ToolArgs[T];

export type FieldKind = 'text' | 'color' | 'enum' | 'number' | 'media' | 'time' | 'bool';

/** One editable field. `path` is kit-defined and stable within a post; `set` takes it as is. */
export type FieldView = { path: string; kind: FieldKind; value: unknown; options?: string[]; limit?: string };

/** The recipe as the agent sees it: every element of the post with its editable fields. */
export type RecipeView = {
  vertical: Vertical;
  status: PostSnapshot['status'];
  elements: { id: string; kind: string; label: string; fields: FieldView[] }[];
};

export type TouchedWhat = 'words' | 'media' | 'look' | 'structure' | 'timing' | 'sound';
/** An element a tool changed, so `render` redraws only those and runs their downstream steps (G3). */
export type Touched = { element: string; what: TouchedWhat };

/** A change a tool did not make itself but that must follow from its change (declared by the tool, run by the engine). */
export type FollowOn = { element: string; what: TouchedWhat; why: string };

/** A house rule the edit broke on purpose (D16); shown on the review screen. */
export type SetAside = { rule: string; where: string };

export type ToolError = 'not_for_this_type' | 'bad_args' | 'not_found' | 'failed';
export type ToolResult =
  | {
      ok: true;
      summary: string;
      touched: Touched[];
      /** Changes that must follow this one (e.g. a title edit that needs the caption redone). */
      follows?: FollowOn[];
      spentUsd: number;
      setAside?: SetAside[];
      /** True when the change can alter a fact; the engine then runs the fact check on `touched`. */
      factsChanged?: boolean;
      /** Optional extra data for the agent (e.g. browse results, ids). Kept small. */
      data?: unknown;
    }
  | { ok: false; error: ToolError; note: string; spentUsd: number };

/** `hard` never bends (fact check, quotes and numbers only from the source, Real or AI? 50/50). `soft` = house rules set aside. */
export type CheckResult = { hard: string[]; soft: SetAside[] };

/** The recipe and its files before the first change of a message; Undo restores it. */
export type Snapshot = { recipe: unknown; files: string[] };

/** What the agent could only do by a fallback route, or after many tries: kept as a `gap` row so recurring misses can be counted. */
export type Gap = { element: string; words: string; routes: string[]; misses: string[]; attempts: number };

/** One change as the agent reports it; one `kind = 'change'` row each (the error trends log). */
export type ReportedChange = { what: string; errorCategory: ErrorCategory; stageTag: string; tools: string[] };

/** Something the person attached in the box (G1). Images live in the hub's media storage. */
export type Attachment = { id: string; kind: 'image' | 'link'; url: string; name?: string };

export type LoadedPost = { status: PostSnapshot['status']; recipe: unknown; view: RecipeView; files: string[] };

export type KitCtx = {
  q: Query;
  refs: ActionTarget;
  post: LoadedPost;
  meter: CostMeter;
  attachments: readonly Attachment[];
  now: () => Date;
  /** The person's words in this message (its request, and their answer to the agent's question), when the agent set it. */
  request?: string;
};

/**
 * Scratch shared by the steps of one `cost` call (see ToolImpl.estimateUsd): the post as the earlier steps leave it
 * (`recipe`), and the shared work already priced (`once`: one redraw of the post, one reviewer pass, one new still).
 */
export type CostPlan = { recipe?: unknown; once?: Record<string, true> };

/** `usd` the first time a cost call prices shared work `key`, 0 after (no plan: always `usd`, a step priced alone). */
export function onceUsd(plan: CostPlan | undefined, key: string, usd: number): number {
  if (!plan) return usd;
  plan.once ??= {};
  if (plan.once[key]) return 0;
  plan.once[key] = true;
  return usd;
}

export type ToolImpl<A> = {
  /**
   * Cost estimate in USD before running; 0 for free tools. `plan` is one scratch object per `cost` call, shared by
   * its steps in order: a kit may keep the post as the earlier steps leave it there, so a step that redoes work an
   * earlier step already pays for (two fields of one rebuilt scene) is not priced twice.
   */
  estimateUsd(args: A, post: LoadedPost, plan?: CostPlan): number;
  run(ctx: KitCtx, args: A): Promise<ToolResult>;
  /**
   * Whether this step can change a fact, so the agent prices the kit's fact check on it (the check runs when the
   * result says `factsChanged`). Absent: write and swap_item do, the rest don't.
   */
  checksFacts?(args: A, post: LoadedPost): boolean;
  /**
   * Set when the type doesn't have this tool and says why: `run` answers not_for_this_type with this reason, and
   * coverage does not count the tool.
   */
  notForThisType?: string;
};

/**
 * A kit's HTML for its elements, so `edit_html` can change any element's look or words directly (each type's kit
 * supplies its own). Media stay as the store's placeholders (e.g. {{photo}}); the store swaps them back when it draws.
 */
export type HtmlStore = {
  /** Element ids that edit_html can edit. */
  elements(post: LoadedPost): string[];
  /**
   * The element a tool's target lands on, resolved the way the kit's own tools resolve it (its default target, its
   * aliases, normalized paths, fields served outside the view); null when it can't tell. Built on the adapter with
   * adapterElementOf, else viewElementOf (toolbox/tools/edit_html.ts).
   */
  elementOf(post: LoadedPost, target: Target | undefined, tool: KitToolName): string | null;
  /**
   * Current HTML (or scene module source for Explainers/Drama); media as the store's placeholders. A failed result
   * when it can't be read (a video's working folder is gone): edit_html returns it as is, a miss, never a crash.
   */
  htmlOf(ctx: KitCtx, element: string): Promise<{ html: string; placeholders: string[]; language: 'html' | 'scene-module' } | Extract<ToolResult, { ok: false }>>;
  /** The words a reader sees in this store's HTML, for whether an edit changed them (absent: htmlText). A scene module's are its strings. */
  textOf?(html: string): string;
  /** Stores it, marks the element hand-edited, returns the touched element (what: 'look'). */
  save(ctx: KitCtx, element: string, html: string): Promise<ToolResult>;
  handEdited(post: LoadedPost): Set<string>;
  /**
   * Whether a change at `path` still works on a hand-edited element (media, caption, alt text, clearing the custom
   * design with null). `value` is what `set` would put there (undefined for write and design), so a null clear is
   * open while new HTML through `set` is not: that goes through edit_html.
   */
  stillOpen(path: string, value: unknown): boolean;
};

/** What htmlOf gives when it can read the element. */
export type HtmlRead = Exclude<Awaited<ReturnType<HtmlStore['htmlOf']>>, { ok: false }>;
/** htmlOf's answer when it read the element; throws with the store's note when it could not (for callers that need the HTML). */
export function htmlRead(r: Awaited<ReturnType<HtmlStore['htmlOf']>>): HtmlRead {
  if ('ok' in r) throw new Error(r.note);
  return r;
}

/** What set, write and design answer on a hand-edited element (outside the paths its store keeps open). */
export const HAND_EDITED_NOTE = 'This element is hand-edited: change its look or words with edit_html.';
/** What they answer when the post has hand-edited elements and the target can't be placed on one element. */
export const UNPLACED_NOTE = 'This post has hand-edited elements and this target could not be placed on one element: name the element or a field path from read_post.';

/** Rendered output: file paths stored on the post, and images (absolute local paths or https URLs) the agent can look at. */
export type RenderOut = { files: string[]; images: string[] };

export interface RevisionKit {
  vertical: Vertical;
  label: string;
  stageTags: readonly string[];
  /** Static text about how this type is made. Goes in the system prompt; never restates the shared instructions. No example posts or edits. */
  guide: { steps: string; design: string; rules: string; fields: string };
  load(q: Query, refs: ActionTarget): Promise<LoadedPost | null>;
  snapshot(q: Query, refs: ActionTarget): Promise<Snapshot>;
  restore(q: Query, refs: ActionTarget, snap: Snapshot): Promise<void>;
  tools: Partial<{ [T in KitToolName]: ToolImpl<ArgsOf<T>> }>;
  factCheck(ctx: KitCtx, targets?: Target[]): Promise<CheckResult>;
  typeChecks(ctx: KitCtx): Promise<CheckResult>;
  /** Renders the current recipe's touched elements and runs the type's downstream steps (G3, G4). */
  render(ctx: KitCtx, touched: Touched[]): Promise<RenderOut>;
  /** Current render images for `view` (optionally one element or a moment). */
  view(ctx: KitCtx, target?: Target, atMs?: number): Promise<string[]>;
  unschedule(q: Query, refs: ActionTarget): Promise<{ ok: boolean; note: string }>;
  /** What one fact check of this type really costs (the agent adds it to a step that can change a fact). Absent: FACT_CHECK_ESTIMATE_USD. */
  factCheckUsd?: number;
  /**
   * swap_item here only replaces what one element shows, one for one, and never which elements exist (Real or AI:
   * a new image for the same round and truth), so the agent's structure gate skips it.
   */
  swapKeepsStructure?: boolean;
  /** The kit's HTML store, when its elements can be edited as HTML (edit_html, and the hand-edited refusal). */
  html?: HtmlStore;
  /** A kit built on first use (lazyKit) is built once this resolves, so its estimates are real. The agent awaits it first. */
  ready?(): Promise<void>;
}

export const notForThisType = (note: string): ToolResult => ({ ok: false, error: 'not_for_this_type', note, spentUsd: 0 });
