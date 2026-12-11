// Capability note: News photo finder. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'news-photo-finder',
  name: 'News photo finder',
  paths: ['lib/news-photos'],
  makes: 'One real, press-style photograph for a news story, found in the article itself, other outlets covering the same story and an image search, then fitted into a photo band.',
  strongAt: 'Picking a clear, relevant real photo of a specific news event. It rejects logos, AI-made images, watermarks, TV-logo or text overlays and clickbait thumbnails, and never reuses a photo already posted.',
  weakAt: 'Only finds photos that already exist for the story, so it cannot deliver a particular scene, pose or composition. Licences are unknown, so each photo is used once and never banked. One photo per story.',
  adaptable: 'Takes any headline, text and link, so anything built around a news story can use it. Small picks are upscaled when they have to stretch.',
  runs: "Social VM (Last Few Days, photo revisions), the Stories worker (Morning Download) and Wild Card's post generator. Each story costs one image search plus Jev grading.",
  reuse: 'Callable today: a library with its dependencies passed in; input is { headline, text, url, duplicateUrls }.',
  updated: '2026-12-06',
};

export default note;
