// Capability note: Verified people, company and product photos. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'verified-photo-finder',
  name: 'Verified people, company and product photos',
  paths: ['lib/social/photos'],
  makes: 'Up to two ranked photos per request: a named public figure, a company (CEO headshot, headquarters, official images), its logo, or a product, event or theme from article photos and open archives.',
  strongAt: 'The right face for a named public figure and the right logo for a company: identity comes only from verified Wikidata entries, never from tags. Archive photos are openly licensed only (public domain, CC0, CC BY, CC BY-SA). Face detection guides crops.',
  weakAt: 'Cannot find private people or anyone without a Wikidata photo. Generic or thematic shots come from open archives and can look plain. Will not reuse a photo within 7 days.',
  adaptable: 'Shaped around the carousel brief, a list of subjects to show; another pipeline has to phrase its needs as those subjects.',
  runs: 'Social VM (Carousels) and Stories. Search and archive lookups only, no image generation.',
  reuse: 'Partly: through the carousel subject shape; a generic entry point would need a small wrapper.',
  updated: '2026-12-04',
};

export default note;
