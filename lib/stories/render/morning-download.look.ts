// Look note: Morning Download. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this look is for, what makes it
// recognisable, its durable assets or what breaks it, update this note in the same change and set
// `updated`.
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'morning-download',
  name: 'Morning Download (news in Stories)',
  paths: [
    'lib/stories/render/StoryFrame.tsx',
    'lib/stories/render/stories.css',
    'lib/stories/build/morning-download.ts',
  ],
  fits:
    'News in Stories: the daily set of what you need to know in AI today, and any Story whose job ' +
    'is to tell people what just happened.',
  signature:
    'The photo hangs from the top of the frame and fades into one of four grounds (charcoal with ' +
    'warm light, white with a faint drafting grid, an orange flood, or green), and the words sit ' +
    'below, where the photo has faded. A small masthead with the logo, the series name and the ' +
    'story’s position; light Roboto body; a typed "next" cue with a long thin arrow. The opener ' +
    'promises "What you need to know in AI today" over a strip of hidden cards.',
  durableAssets: [
    {
      path: 'lib/stories/render/assets/helios-logo.png',
      what: 'the Helios logo, whole, in a white ring on orange and green',
    },
  ],
  never:
    'Never a photo as a card or text over the picture before it fades. Never a cropped or covered ' +
    'logo, a button or pill as the cue, or progress pips. Never an uncredited photo, an upscaled ' +
    'sharp photo, or a cut-off subject.',
  madeWith: ['story-frames', 'news-photo-finder'],
  updated: '2026-12-04',
};

export default look;
