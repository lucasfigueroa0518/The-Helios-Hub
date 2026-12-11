// Capability note: Voiceover. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'voiceover',
  name: 'Voiceover',
  paths: ['lib/reel-ai-drama/render/voice.ts', 'explainers/hyperframes-skills/media-use/audio'],
  makes: 'Narration of a script in the page\'s one HeyGen voice, with word timings for captions.',
  strongAt: 'One consistent voice across Explainers, Real Case and AI Drama.',
  weakAt: 'A single voice that ignores its speed setting; word timings drift by about 0.1 s. No character voices and no lip-sync.',
  adaptable: 'Any script in. The voice is a database setting, so changing it changes every pipeline.',
  runs: 'HeyGen API, called from each worker.',
  reuse: 'Callable through the AI Drama voice module or the vendored audio script.',
  updated: '2026-12-04',
};

export default note;
