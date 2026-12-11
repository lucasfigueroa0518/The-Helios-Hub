// Capability note: AI image generation. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'ai-images',
  name: 'AI image generation',
  paths: ['lib/lfd/cover', 'lib/reels/visual/image.ts', 'lib/stories/roa/generate.ts', 'lib/reel-ai-drama/harvest/sketch.ts'],
  makes: 'New images from a prompt with OpenAI\'s image models: tall 9:16 backgrounds, photoreal-looking symbolic scenes edited from up to 6 real story photos, convincing fake photos (Real or AI), and hand-drawn sketches and whiteboard drawings.',
  strongAt: 'Scenes, settings, backgrounds and objects that do not exist as photos, and a consistent drawn style.',
  weakAt: 'Real people and exact logos must come from real photos and the logo bank, not generation, and a generated image must never pass as a real news photo. Every image costs money (a cover edit is estimated at about $0.10).',
  adaptable: 'The underlying calls are prompt in, image out; only the prompts belong to their pipelines.',
  runs: 'OpenAI API directly, plus fal for the photo-edit model; any worker can call it.',
  reuse: 'Callable today: generateBackground in lib/reels/visual/image.ts and lib/lfd/cover/fal-image.ts are generic.',
  updated: '2026-12-04',
};

export default note;
