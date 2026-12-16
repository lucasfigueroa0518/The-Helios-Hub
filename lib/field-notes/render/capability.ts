// Capability note: Field Notes slides. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'field-notes-slides',
  name: 'Field Notes slides',
  paths: ['lib/field-notes/render'],
  makes: 'Six-slide carousels on the team\'s own photos with handwritten lettering: a cover on a Faces photo, exactly four tip slides (one tip each) and a Follow slide.',
  strongAt: 'Showing the real people behind the page; it is the only tool that uses our own faces.',
  weakAt: 'Limited to photos the team has already put in the photo pool, in the Field Notes look. At most two Faces photos per post (the cover\'s counts), so the other slides need working, scenery or event photos; a post waits when it has fewer than four usable tips or not enough non-Faces photos.',
  adaptable: 'A natural fit for personal posts about the team; other content would need its own layout.',
  runs: 'Social VM; headless rendering, no paid API.',
  reuse: 'renderSlide is the entry point; content follows the Field Notes tip format.',
  updated: '2026-12-15',
};

export default note;
