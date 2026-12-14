// Capability note: Field Notes slides. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'field-notes-slides',
  name: 'Field Notes slides',
  paths: ['lib/field-notes/render'],
  makes: 'Slides built on the team\'s own photos (the Faces pool) with handwritten lettering.',
  strongAt: 'Showing the real people behind the page; it is the only tool that uses our own faces.',
  weakAt: 'Limited to photos the team has already put in the Faces pool, in the Field Notes look. A slide can be hand-edited as HTML (the revision agent changes the template HTML, photo kept as a placeholder); it then stops following the template layout and darkening rules.',
  adaptable: 'A natural fit for personal posts about the team; other content would need its own layout.',
  runs: 'Social VM; headless rendering, no paid API.',
  reuse: 'renderSlide is the entry point; content follows the Field Notes tip format.',
  updated: '2026-12-13',
};

export default note;
