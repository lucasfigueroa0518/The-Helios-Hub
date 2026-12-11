// Capability note: Sound effects and music. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'sound-and-music',
  name: 'Sound effects and music',
  paths: ['explainers/design/sfx', 'explainers/world-kit/music.mjs', 'explainers/reel-ai-drama/kit/sfx-library.mjs', 'explainers/reel-ai-drama/kit/sound.mjs', 'explainers/reel-ai-drama/kit/music.mjs', 'lib/reel-ai-drama/render/sound-design.ts', 'lib/reels/music', 'lib/reels/sfx'],
  makes: 'Event-timed sound effects from one shared, free-licensed library (about 1,340 clips plus 19 ambience beds), music beds from HeyGen\'s catalogue (upbeat funk, indie or hip-hop; tense documentary beds), and, for reels, trending Instagram songs attached at publish.',
  strongAt: 'Rich foley (paper, pen, clicks, whooshes) placed on exact moments. A screen keeps any sound containing a voice or singing out. AI Drama reels open on a clearly heard song (gain 0.42+, no stop in the first 3 s) and get a riser into every hit, each riser at most twice a reel and never twice in a row, from a configurable shortlist (lib/reel-ai-drama/render/risers.ts).',
  weakAt: 'Few music tracks are long, so beds loop, and AI-made tracks can hide a faint vocal. New sounds stay out until screened on a Mac. Trending songs can only ride on reels at publish, never inside a rendered video.',
  adaptable: 'The library is plain files any renderer can read. Only AI Drama has a model-written sound plan.',
  runs: 'Files in the repo plus HeyGen\'s catalogue; trending songs through Meta\'s audio API.',
  reuse: 'The library is callable today; trending songs only for reels published through the Meta API.',
  updated: '2026-12-10',
};

export default note;
