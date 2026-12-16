// Look note: Field Notes. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this look is for, what makes it
// recognisable, its durable assets or what breaks it, update this note in the same change and set
// `updated`.
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'field-notes',
  name: 'Field Notes (tips on team photos)',
  paths: ['lib/field-notes/render'],
  fits:
    'Practical AI tips and how-tos, and any post that speaks as the team, in person.',
  signature:
    'Real iPhone photos of the team, full bleed, with feathered darkening behind the words. White, ' +
    'left-aligned text with a faint shadow: a Pragmatica headline, Roboto body, monospace for ' +
    'anything you would type. Pen-stroke handwriting only on the cover ("field notes" over the tip ' +
    'count) and the follow slide. Six slides: a cover on our faces, four tips, a follow slide; faces ' +
    'appear on the cover and at most one other slide. It reads like a page from someone’s notebook, not an ad.',
  durableAssets: [
    { path: 'lib/field-notes/render/hershey-sans.ts', what: 'the single-stroke pen handwriting' },
  ],
  never:
    'Never text over faces. No underlines, arrows or boxes, no marker fonts, no filters or AI on ' +
    'the photos, no outside logos and no Helios logo.',
  madeWith: ['field-notes-slides'],
  updated: '2026-12-15',
};

export default look;
