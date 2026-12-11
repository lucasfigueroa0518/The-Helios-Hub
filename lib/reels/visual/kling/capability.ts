// Capability note: AI video clips. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'ai-video-clips',
  name: 'AI video clips',
  paths: ['lib/reels/visual/kling', 'lib/reels/visual/higgsfield'],
  makes: 'A silent 10-second clip that animates a still image from a prompt (Kling 2.5 Turbo on fal).',
  strongAt: 'Gentle camera or ambient motion over an AI-made or real background.',
  weakAt: 'No sound and one prompt per clip, at about $0.42 a clip. A Higgsfield client for Kling 3.0 exists but nothing uses it.',
  adaptable: 'Still image plus prompt in, clip out; any pipeline can call it.',
  runs: 'fal API, called today only from the reels worker.',
  reuse: 'Callable today (generateKlingClip).',
  updated: '2026-12-04',
};

export default note;
