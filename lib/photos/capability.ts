// Capability note: Photo bank and shared photo finder. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'photo-bank',
  name: 'Photo bank and shared photo finder',
  paths: ['lib/photos', 'lib/media-library', 'lib/revisions/toolbox/engines/bank-then-search.ts'],
  makes: 'A growing, tagged store of vetted photos that every finder feeds, and a shared finder that fills photo frames per content type from the story harvest or, for Real or AI, free archives (the bank, Wikimedia Commons featured photos, NASA). Revisions use that archives route as their one photo route for find on any post type (the bank first, then a targeted Commons and NASA search from the part\'s own words or the person\'s search words): free, one photo or a miss.',
  strongAt: 'Reusing photos already vetted, each with a known licence class (open, government, company, generated). Spending is capped at $0.30 a post.',
  weakAt: 'Only as broad as what earlier runs collected. Carousels get only open or government photos marked safe to reuse; AI-made Real or AI images never go to another type. The shared finder sits behind a per-type switch that still defaults to the older finders.',
  adaptable: 'A new content type needs its own photo profile added in code before the shared finder serves it.',
  runs: 'Supabase table plus a private bucket; the finder runs inside each content type\'s worker.',
  reuse: 'The bank reader is callable today; the shared finder needs a new profile per type.',
  updated: '2026-12-13',
};

export default note;
