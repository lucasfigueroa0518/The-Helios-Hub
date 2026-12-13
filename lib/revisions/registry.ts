import { aiEventsDescription } from './descriptions/ai-events';
import { carouselsDescription } from './descriptions/carousels';
import { wildCardDescription } from './descriptions/wild-card';
import { explainersDescription } from './descriptions/explainers';
import { lastFewDaysDescription } from './descriptions/last-few-days';
import { aiTriviaDescription, realOrAiDescription, storiesDescription } from './descriptions/stories';
import { textOnScreenDescription } from './descriptions/text-on-screen';
import { reelAiDramaDescription } from '@/lib/reel-ai-drama/revisions';
import { LEAF_TOOLS, TYPE_LEAVES } from './coverage';
import type { RevisionKit } from './kit';
import { KITS } from './kits';
import { VERTICAL_LABELS } from './labels';
import type { ContentTypeDescription, Vertical } from './types';

/** Reels are shown to people as "text on screen", never "trial reels" (labels.ts, shared with the post view). */
export { VERTICAL_LABELS };

// Real descriptions (Tasks 6-11) are added here.
const STATIC: Partial<Record<Vertical, ContentTypeDescription>> = { ai_events: aiEventsDescription, carousels: carouselsDescription, last_few_days: lastFewDaysDescription, stories: storiesDescription, ai_trivia: aiTriviaDescription, real_or_ai: realOrAiDescription, reels: textOnScreenDescription, explainers: explainersDescription, reel_ai_drama: reelAiDramaDescription, wild_card: wildCardDescription };

let extra: Partial<Record<Vertical, ContentTypeDescription>> = {};
let extraKits: Partial<Record<Vertical, RevisionKit>> = {};
let staticHidden = false;

/**
 * The vertical's revision kit (revisions that do anything), or null: then its box messages run on the
 * old path (descriptions, editor, caps) unchanged, so each type moves over on its own (CONTRACT §10).
 */
export function kitFor(v: Vertical): RevisionKit | null {
  return extraKits[v] ?? (staticHidden ? undefined : KITS[v]) ?? null;
}

/** Register a kit (tests register fakes; it overrides lib/revisions/kits/index.ts). */
export function registerKit(k: RevisionKit): void {
  extraKits[k.vertical] = k;
}

export function descriptionFor(v: Vertical): ContentTypeDescription | null {
  return extra[v] ?? (staticHidden ? undefined : STATIC[v]) ?? null;
}

/** Register a description (tests register fakes; it overrides the static map). */
export function registerDescription(d: ContentTypeDescription): void {
  extra[d.vertical] = d;
}

/**
 * Test hook: empties the registered extras (descriptions and kits) AND hides the static maps, so tests
 * see an empty registry whatever real descriptions are added later. Call
 * restoreRegistryForTest() (in a finally) to bring the static map back.
 */
export function clearRegistryForTest(): void {
  extra = {};
  extraKits = {};
  staticHidden = true;
}

/** Test hook: drops registered extras and un-hides the static map. */
export function restoreRegistryForTest(): void {
  extra = {};
  extraKits = {};
  staticHidden = false;
}

/**
 * Coverage as code (COVERAGE.md): every leaf the kit's type has (TYPE_LEAVES) must be makeable by at least
 * one tool in LEAF_TOOLS[leaf] that the kit implements. Returns the leaves no implemented tool can make
 * (empty = covered). tests/revisions-coverage.test.ts runs it on every kit in KITS.
 */
export function kitCoverageGaps(kit: RevisionKit): { leaf: string; needsOneOf: readonly string[] }[] {
  const gaps: { leaf: string; needsOneOf: readonly string[] }[] = [];
  for (const leaf of TYPE_LEAVES[kit.vertical] ?? []) {
    const tools = LEAF_TOOLS[leaf] ?? [];
    // A tool that only says why the type doesn't have it (notForThisType) makes nothing.
    if (!tools.some((t) => !!kit.tools[t] && !kit.tools[t]!.notForThisType)) gaps.push({ leaf, needsOneOf: tools });
  }
  return gaps;
}
