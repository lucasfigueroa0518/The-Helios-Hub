// Capability note: Text-on-screen reels. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'text-on-screen-reels',
  name: 'Text-on-screen reels',
  paths: ['lib/reels/visual', 'helios_text_engine'],
  makes: 'Short reels of words over a moving background: a written scene, an AI background in one of four colour looks (noir, paper, orange, green), the words drawn on it, a Kling motion clip, and an opening hook effect (blue screen, colour bars, glitch, invert, thermal, VHS) with its sound.',
  strongAt: 'Fast, text-led reels. The text engine draws exactly the words it is given, in Inter, and never rewrites them. In revisions the words plate can be hand-edited as HTML (html-plate.ts): the browser draws it as a transparent layer over the same clip, so any layout, box or type the brand allows is possible, and the hook and its sound keep their timing.',
  weakAt: 'Lines that do not fit are dropped with a warning; a hand-edited HTML plate gets no fit check, so its words can overflow. The clip under the plate is never HTML. Four colour looks and six hook effects are the whole visual range. Trending music is attached at publish, not mixed in.',
  adaptable: 'The text engine is a standalone command that draws words on any image; the rest is welded to the reels tables.',
  runs: 'Reels worker on the Social VM; Python for the text engine; Playwright (headless Chromium) for a hand-edited HTML plate.',
  reuse: 'The text engine is callable today; the full reel only through its own pipeline.',
  updated: '2026-12-13',
};

export default note;
