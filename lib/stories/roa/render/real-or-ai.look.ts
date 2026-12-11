// Look note: "Real or AI?". The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this look is for, what makes it
// recognisable, its durable assets or what breaks it, update this note in the same change and set
// `updated`.
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'real-or-ai',
  name: '"Real or AI?" (the daily photo game)',
  paths: ['lib/stories/roa/render'],
  fits:
    'Posts about the Real or AI game, and any post of the same kind: one picture, and the viewer ' +
    'decides whether it is a real photo or AI-made before the answer shows.',
  signature:
    'Instagram’s own story-editor feel. The photo carries it: full-bleed and undimmed while ' +
    'the viewer guesses, with only "Real or AI?" in rounded highlight boxes, Pragmatica uppercase. ' +
    'The answer is one big word and nothing else: REAL on a white box or AI on an orange box, over ' +
    'the photo dimmed a little. The series is marked by two tilted cards, a blue REAL card and a ' +
    'pink AI card, which close the set with a dare to play the game. Plain, punchy words. Nothing ' +
    'else tilts, and there is no mascot.',
  durableAssets: [
    {
      path: 'lib/stories/roa/render/assets/roa-mark.svg',
      what: 'the two-card mark: a blue REAL card and a pink AI card, tilted apart',
    },
    {
      path: 'lib/stories/roa/render/roa.css',
      what: 'the label and answer boxes (REAL on white, AI on orange)',
    },
  ],
  never:
    'Never anything over the photo during the guess beyond the label, never a hint or a circled ' +
    'tell, and never text over the subject. Never a critter or mascot. Never a dark, murky or ' +
    'unpleasant photo: picks are bright, clear and pleasant to look at.',
  madeWith: ['story-frames', 'ai-images'],
  sourceOfTruth:
    'The mark comes from the website game (FIGMAHELIOSWEBSITE src/game/roa/roa.css, .ra-hero, at ' +
    '31945f0), saved here as roa-mark.svg on 2026-12-04; main also draws it in CSS (Mark() in ' +
    'RoaSlide.tsx, .rs-mark in roa.css). The Story slides are the hub’s own; the game copied ' +
    'them. Describes main as of 2026-12-04 (the reveal shows only the answer since 2026-12-01).',
  updated: '2026-12-04',
};

export default look;
