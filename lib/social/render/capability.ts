// Capability note: Feed slides and carousels. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'feed-slides',
  name: 'Feed slides and carousels',
  paths: ['lib/social/render'],
  makes: '1080x1350 feed slides and carousels from HTML templates in the Helios design system: text, photos, logos and icons, with a fit check. AI Events has five premium looks.',
  strongAt: 'Clean, on-brand text-and-photo carousels; overflowing text is caught before posting.',
  weakAt: 'Layouts come from a fixed set of templates and layout buckets, so a new arrangement needs a new template. Icons stand in when there is no photo. A slide can also be hand-edited as HTML (the revision agent opens its current HTML and changes it): that slide then stops following its template, so later word changes go through the HTML, not the fields.',
  adaptable: 'A new layout is new HTML; any slide content can be passed in.',
  runs: 'Headless Chromium on the Social VM; no paid API.',
  reuse: 'Callable today with a slide\'s content; new arrangements are added as templates.',
  updated: '2026-12-13',
};

export default note;
