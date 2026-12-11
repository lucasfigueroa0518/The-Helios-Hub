// Look note: AI Events this week. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this look is for, what makes it
// recognisable, its durable assets or what breaks it, update this note in the same change and set
// `updated`.
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'ai-events',
  name: 'AI Events this week (ranked list)',
  paths: ['lib/ai-events', 'lib/social/render/ai-events', 'lib/social/render/drafts/ai-events.css'],
  fits:
    'Ranked lists of things to go to or do, like the week’s AI events in a city, that point ' +
    'people to a free resource.',
  signature:
    'A cover that is only the hook and the call to action ("N AI networking events in Miami this ' +
    'week. Ranked."). Then one item per slide under a big rank number, counting up toward number ' +
    'one, which stays locked and blurred on a teaser slide. Each week wears one of four premium ' +
    'looks (a spotlight beam, frosted obsidian glass, white daylight, a huge orb), never one of the ' +
    'last two used. The Helios mark appears only on the closing slide.',
  durableAssets: [
    { path: 'public/social/helios-mark-hd.png', what: 'the Helios mark for the closing slide' },
  ],
  never:
    'Never name number one before the end. The mark only on the closing slide, always whole. The ' +
    'lit line is solid orange, never gradient text. No emoji, no exclamation marks, no textures.',
  madeWith: ['feed-slides'],
  updated: '2026-12-04',
};

export default look;
