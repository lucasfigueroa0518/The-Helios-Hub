// Look note: Explainers critter scenes. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this look is for, what makes it
// recognisable, its durable assets or what breaks it, update this note in the same change and set
// `updated`. Drawn by the Explainers world kit (capability.ts beside this file).
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'critter-scenes',
  name: 'Critter scenes (cartoon and comic moments)',
  paths: [
    'explainers/world-kit/cast.js',
    'explainers/world-kit/acting.js',
    'explainers/world-kit/wear.js',
    'explainers/world-kit/animals.js',
    'explainers/world-kit/drawn.js',
    'explainers/world-kit/set.js',
    'explainers/world-kit/lens.js',
    'explainers/world-kit/light.js',
    'explainers/world-kit/analogy.js',
    'explainers/world-kit/props',
    'explainers/world-kit/reference/critter-d',
    'explainers/recipe/house-style.md',
    'lib/wild-card/generator/critters.ts',
  ],
  fits:
    'Comic or everyday moments acted out: an analogy, a relatable situation, a little scene with ' +
    'characters.',
  signature:
    'A front-on room drawn flat: warm wall, wainscot and a perspective floor on a paper ground with ' +
    'a faint grid; lit top, mid front, dark side, no gloss or glow. The characters are critters: ' +
    'flat rounded tiles on two ink legs with big eyes and no mouth, acting through their lids, ' +
    'pupils, tilt and arms, holding still and then snapping into a pose. The hero is orange; others ' +
    'are green, ink or white. A role is one small head piece and one hand prop. Labels are Helios ' +
    'pills.',
  durableAssets: [
    {
      path: 'explainers/world-kit/reference/critter-d',
      what: 'critter D, the one character every scene uses',
    },
  ],
  never:
    'Never people or hands: critters are the only characters, and animals are never critters. A ' +
    'critter is its own character: it never stands in for the viewer, the "me" of a post, a real ' +
    'person, a real product, or any AI, named or not. It always stands inside a scene drawn with ' +
    'it, never cut out onto another ' +
    'picture or a plain background. No mouth or brows, nothing over the eyes, nothing worn but one ' +
    'head piece or a bow tie. Two signifiers per critter at most. Orange for the hero and at most ' +
    'one more thing. No grain.',
  madeWith: ['explainers-world-kit'],
  updated: '2026-12-07',
};

export default look;
