// Capability note: Real video clips. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'video-finder',
  name: 'Real video clips',
  paths: ['lib/video-finder'],
  makes: 'A real footage clip for a news story, with a poster frame, found in article embeds, related articles, video search, YouTube and X posts, and graded golden, good or none.',
  strongAt: 'Real b-roll of an event or product, at about $0.02 a story. In testing it found usable footage for 24 of 35 stories.',
  weakAt: 'Rejects news packages and talking-head commentary. YouTube\'s bot wall forces 30-minute back-offs. Small clips are not upscaled.',
  adaptable: 'Nothing in it is product-specific.',
  runs: 'Last Few Days and Morning Download workers; needs yt-dlp and ffmpeg.',
  reuse: 'Callable today (createVideoFinder).',
  updated: '2026-12-04',
};

export default note;
