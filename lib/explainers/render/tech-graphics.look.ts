// Look note: Explainers tech graphics. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this look is for, what makes it
// recognisable, its durable assets or what breaks it, update this note in the same change and set
// `updated`. Drawn by the Explainers world kit (capability.ts beside this file).
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'tech-graphics',
  name: 'Tech graphics (how AI works, in Soft 3D and glass)',
  paths: [
    'explainers/world-kit/glass.js',
    'explainers/world-kit/explain.js',
    'explainers/world-kit/objects.js',
    'explainers/world-kit/light.js',
    'explainers/world-kit/cards.js',
    'explainers/recipe/house-style.md',
  ],
  fits:
    'Posts that show how something in AI works: a mechanism, a flow, what happens inside a system.',
  signature:
    'Soft 3D objects seen at an angle: graded faces, rounded lit edges, no outlines, a warm ' +
    'contact shadow, one key light from the top right. Frosted glass cards, glossy icon tiles, ' +
    'pills and packets travelling along routes. A warm paper studio by day, the dark premium stage ' +
    'for night. Two to four things on screen, one moving, one label at a time. Each colour has a ' +
    'job: slate for systems, mustard for data, teal for the payoff, orange only for the one thing ' +
    'to look at. Big lowercase Pragmatica captions, two lines at most.',
  durableAssets: [
    { path: 'explainers/frame-presets/helios/icons', what: 'the house icon set' },
  ],
  never:
    'No photos, stock footage, emoji, outside brands or likenesses; no infographic templates, ' +
    'bullets or headlines on screen. No grain. Objects never get faces. Orange is never ' +
    'decoration. Cuts, not crossfades.',
  madeWith: ['explainers-world-kit'],
  updated: '2026-12-04',
};

export default look;
