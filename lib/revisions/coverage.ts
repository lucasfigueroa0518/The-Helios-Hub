/**
 * The coverage map as code (planning/Social Hub/2026-12-10-revisions-do-anything/COVERAGE.md and the type
 * matrix in MECE.md): every leaf of the change tree, the kit tools that make it, and which types have it.
 * tests/revisions-coverage.test.ts checks every kit against it, so coverage is a test, not a doc.
 */
import type { KitToolName } from './kit';
import type { Vertical } from './types';

/**
 * Kit tools that can make each leaf (any one suffices). Engine-side tools (render, checks) are left out. edit_html
 * counts wherever design does: the look and layout leaves.
 */
export const LEAF_TOOLS: Record<string, readonly KitToolName[]> = {
  '1.1': ['set', 'write'],
  '1.2': ['write', 'set'],
  '1.3': ['set', 'find'],
  '1.4': ['write', 'voice'],
  '1.5': ['set', 'time'],
  '1.6': ['set', 'write'],
  '1.7': ['set'],
  '1.8': ['set', 'voice'],
  '2.1': ['find', 'generate', 'swap_item'],
  '2.2': ['find', 'time', 'set'],
  '2.3': ['set'],
  '2.4': ['set', 'design', 'edit_html'],
  '2.5': ['set', 'design', 'generate', 'edit_html'],
  '2.6': ['set', 'design', 'edit_html'],
  '2.7': ['generate'],
  '3.1': ['set', 'design', 'edit_html'],
  '3.2': ['set', 'design', 'edit_html'],
  '3.3': ['set', 'design', 'edit_html'],
  '3.4': ['set', 'design', 'edit_html'],
  '3.5': ['design', 'edit_html'],
  '3.6': ['set'],
  '4.1': ['arrange'],
  '4.2': ['arrange', 'set', 'generate'],
  '4.3': ['arrange', 'write'],
  '4.4': ['set'],
  '4.5': ['swap_item'],
  '5.1': ['voice'],
  '5.2': ['score'],
  '5.3': ['score'],
  '5.4': ['score'],
  '6.1': ['time', 'arrange', 'set'],
  '6.2': ['time'],
  '6.3': ['time'],
  '6.4': ['set', 'time'],
  '6.5': ['set', 'generate', 'design', 'edit_html'],
  '6.6': ['set', 'score'],
};

function range(from: string, to: string): string[] {
  const keys = Object.keys(LEAF_TOOLS);
  return keys.slice(keys.indexOf(from), keys.indexOf(to) + 1);
}
const L = (...parts: (string | [string, string])[]) => parts.flatMap((p) => (Array.isArray(p) ? range(p[0], p[1]) : [p]));

/**
 * Leaves each type has: the MECE.md matrix, plus decisions after it:
 * 3.5 custom design on every type (D5, D6), 4.2 cover on AI Drama and text on screen (G7, D21),
 * 1.7 hashtags on every type with an Instagram caption (D13, D16).
 */
export const TYPE_LEAVES: Record<Vertical, readonly string[]> = {
  carousels: L(['1.1', '1.3'], '1.6', '1.7', '2.1', ['2.3', '2.6'], ['3.1', '3.6'], ['4.1', '4.3'], '4.5'),
  last_few_days: L(['1.1', '1.3'], '1.6', '1.7', ['2.1', '2.5'], ['3.1', '3.3'], '3.5', '3.6', ['4.1', '4.3'], '4.5'),
  ai_events: L(['1.1', '1.3'], '1.6', '1.7', '2.1', '2.5', '3.3', '3.4', '3.5', '3.6', ['4.1', '4.3'], '4.5'),
  field_notes: L(['1.1', '1.3'], '1.6', '1.7', '2.1', '2.3', '2.4', ['3.1', '3.3'], '3.5', ['4.1', '4.3'], '4.5'),
  stories: L(['1.1', '1.3'], ['2.1', '2.4'], '3.1', '3.3', '3.4', '3.5', '4.1', '4.2', '4.5', '5.4'),
  ai_trivia: L('1.1', '1.2', '2.5', '3.2', '3.5', '4.4', '4.5', ['5.2', '5.4'], ['6.1', '6.5']),
  real_or_ai: L(['1.1', '1.3'], '2.1', '2.3', '3.3', '3.5', '4.1', '4.4', '4.5'),
  reels: L(['1.1', '1.3'], '1.6', '1.7', '2.1', '2.7', '3.1', '3.5', '3.6', '4.2', '5.2', '5.3', '6.5', '6.6'),
  explainers: L(['1.1', '1.7'], '3.1', '3.5', '4.1', '4.3', ['5.1', '5.4'], ['6.1', '6.5']),
  reel_ai_drama: L(['1.1', '1.8'], ['2.1', '2.7'], ['3.1', '3.3'], '3.5', '4.1', '4.2', '4.3', ['5.1', '5.4'], ['6.1', '6.5']),
  // Wild Card (stills drawn by its composer, kits/wild-card.ts): words, facts, caption and hashtags; the frame's graphic
  // elements, colors, type, layout, brand elements and custom design through a frame remake (design); the arc through
  // a whole-post remake (write). Its pictures are made by its asset makers, so photos (2.1) and the frame count are not
  // revisable here.
  wild_card: L(['1.1', '1.2'], '1.6', '1.7', '2.5', ['3.1', '3.5'], '4.3'),
};
