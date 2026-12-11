// Look note: statement reels (text on screen). The Wild Card judge and post generator read it at
// run time (lib/capabilities). Keep it true: when a change here alters what this look is for, what
// makes it recognisable, its durable assets or what breaks it, update this note in the same change
// and set `updated`. The tool that makes them is capability.ts beside this file.
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'statement-reels',
  name: 'Statement reels (one AI scene, one line of text)',
  paths: [
    'lib/reels/visual/fixed-style-blocks.txt',
    'lib/reels/visual/profiles',
    'lib/reels/visual/motion-grades',
    'lib/reels/visual/overlay.ts',
    'helios_text_engine/spec.json',
  ],
  fits:
    'One strong statement over a moving cinematic scene: an opinion, a hot take, a single striking ' +
    'fact.',
  signature:
    'One photoreal AI scene, gently animated and graded dark: matte black with one orange focal ' +
    'point and an emerald rim light (or a paper, orange or green grade). People only as ' +
    'silhouettes. One statement in white Inter Medium with a thin black stroke, sentence case, four ' +
    'lines at most, centred just above the middle. A half-second glitch or VHS hook at the start.',
  durableAssets: [{ path: 'helios_text_engine/spec.json', what: 'the fixed text style' }],
  never:
    'Never alter the fixed style blocks. No neon, blue or purple, grain, flares, cartoon, or text ' +
    'and logos inside the image; no split scenes and nothing bright in the middle. Never a lit ' +
    'face, and never rewritten words.',
  madeWith: ['text-on-screen-reels', 'ai-video-clips', 'ai-images', 'sound-and-music'],
  updated: '2026-12-04',
};

export default look;
