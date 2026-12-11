// Capability note: Lucas's uploads. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'seed-uploads',
  name: "Lucas's uploads",
  paths: ['lib/wild-card/generator/assets.ts'],
  makes:
    "One of the pictures Lucas attached to a seeded post, placed exactly as he uploaded it. A row's how starts with the upload's number, counted from 1 in the order he attached them, then says what the element shows; one upload per row.",
  strongAt: 'Exactness and cost: the named upload itself, free, with no search, no generation and no vision pick in between.',
  weakAt:
    "Only on a seeded post whose brief says Lucas attached pictures, and only as many as he attached. A number past them, or a row with no number, falls back. It cannot crop, edit or combine uploads; the composer only places and frames them.",
  adaptable: 'Any seeded post about something Lucas has pictures of: our own work, a product screen, a game round, an event.',
  runs: 'In the post maker (makeAssets), wherever the post is made: the seed\'s pictures are already on disk beside the run.',
  reuse: 'Wild Card posts only; the hub hands the seed\'s pictures to makePost as seedImages.',
  updated: '2026-12-10',
};

export default note;
