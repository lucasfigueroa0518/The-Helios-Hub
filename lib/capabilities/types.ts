/**
 * A making tool's capability note: one per tool, in a `capability.ts` (or
 * `<name>.capability.ts` where a folder holds several tools) beside its code,
 * registered in `lib/capabilities/index.ts`.
 *
 * Plain prose a model can reason over. The Wild Card judge reads the assembled card to decide
 * whether the hub can make a post; the post generator reads the same card to choose tools.
 * Code never branches on these words: meaning goes to models.
 *
 * Keep it honest. An over-optimistic note makes the judge pick posts we then fail to make;
 * those failures are logged so the note can be corrected.
 */
export interface CapabilityNote {
  /** Stable kebab-case key. */
  id: string;
  /** Plain name a person and a model would recognise. */
  name: string;
  /**
   * Repo-relative folders and files holding this tool's code. The
   * edit hook (.claude/hooks/capability-note.mjs) reminds agents editing these folders to
   * keep the note current; the most specific match wins. Write it as a literal array of strings.
   */
  paths: string[];
  /** What it produces, in a sentence or two. */
  makes: string;
  /** Where it's strong: what it does reliably well. */
  strongAt: string;
  /** Where it's weak or can't go. */
  weakAt: string;
  /** How far it can be bent to a format or subject it wasn't built for, and what that takes. */
  adaptable: string;
  /** Where it runs, roughly what one use costs and how long it takes. */
  runs: string;
  /** Whether a new pipeline can call it today, or only through its own pipeline. */
  reuse: string;
  /** YYYY-MM-DD the note was last checked against the code. */
  updated: string;
}

export const PROSE_FIELDS = ['makes', 'strongAt', 'weakAt', 'adaptable', 'runs', 'reuse'] as const;

/**
 * A house look: how one kind of post looks so the whole page reads as one brand. One per
 * established look, in a `look.ts` (or `<name>.look.ts`) beside the code that draws it,
 * registered in `lib/capabilities/index.ts`. Every pillar's look belongs to the page, not to the
 * pipeline that built it; a post of the same kind borrows it (planning/Wild Card/making.md).
 * Plain prose for models; code never maps a post type to a look.
 */
export interface LookNote {
  /** Stable kebab-case key. */
  id: string;
  /** Plain name. */
  name: string;
  /**
   * Repo-relative files and folders that define the look (templates, CSS, kit modules, design
   * docs). The edit hook reminds agents editing these to keep the note current. Literal strings.
   */
  paths: string[];
  /** What kind of post this look is for. */
  fits: string;
  /** What makes it recognisable: palette, type, layout, texture, motion, characters. */
  signature: string;
  /** Identity files every post in this look carries when they apply (repo-relative paths). */
  durableAssets: { path: string; what: string }[];
  /** What breaks the look. */
  never: string;
  /** Ids of the capability notes whose tools make this look. */
  madeWith: string[];
  /** Where the look's own source of truth lives, if it's not this repo's code. */
  sourceOfTruth?: string;
  /** YYYY-MM-DD the note was last checked against the code. */
  updated: string;
}

export const LOOK_PROSE_FIELDS = ['fits', 'signature', 'never'] as const;
