// Capability note: Story media harvest. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'story-media-harvest',
  name: 'Story media harvest',
  paths: ['lib/reel-ai-drama/harvest'],
  makes: 'A numbered set of visuals for one story: photos (image search, Wikimedia Commons, Openverse, Wikidata, article images), logos, still frames pulled from YouTube and X videos, page screenshots, cut-out people, and drawn sketches of people with no clean photo.',
  strongAt: 'Gathering many real visuals around one story fast, with face boxes for crops, background-removed cut-outs of central people, 4x upscaling of small images and up to 4 line sketches.',
  weakAt: 'Real media only, apart from the sketches: it cannot invent a scene. It drops the story when too few usable visuals turn up. Video frames need yt-dlp and ffmpeg on the machine.',
  adaptable: 'Input is AI Drama\'s pitch shape, but Last Few Days and the shared photo finder already reuse it, so another pipeline can follow their pattern.',
  runs: 'Social VM (AI Drama worker).',
  reuse: 'Callable through the pitch shape, as lib/photos and lib/lfd/photos.ts already do.',
  updated: '2026-12-04',
};

export default note;
