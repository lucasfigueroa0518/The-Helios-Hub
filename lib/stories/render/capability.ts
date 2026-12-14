// Capability note: Story frames. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'story-frames',
  name: 'Story frames',
  paths: ['lib/stories/render', 'lib/stories/video.ts', 'lib/stories/trivia/render', 'lib/stories/roa/render'],
  makes: '9:16 Instagram Story frames and short Story videos: Morning Download photo-band frames and video-in-band clips, Trivia animated clips and Real or AI frames.',
  strongAt: 'Stories that respect Instagram\'s safe zone and size limits (images under 8 MB).',
  weakAt: 'Built around the three Story products\' layouts; a new Story look means new templates. A hand-edited frame (revisions, edit_html) is drawn from its own HTML with none of the template\'s fit, safe-zone or contrast checks, and an edited Trivia clip skips the fit and seam checks; a band-clip frame\'s edit is the layer over its clip, the clip band itself stays the template\'s.',
  adaptable: 'The renderer takes any HTML frame; the layouts belong to each Story product.',
  runs: 'Stories worker on the Social VM; headless Chromium and ffmpeg.',
  reuse: 'The renderer is callable today; layouts are per product.',
  updated: '2026-12-13',
};

export default note;
