// Look note: the Helios design system, the default every look starts from. The Wild Card judge and
// post generator read it at run time (lib/capabilities). Keep it true: when the design system
// changes what it is for, what makes it recognisable, its durable assets or what breaks it, update
// this note in the same change and set `updated`.
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'helios-design-system',
  name: 'Helios design system (the default)',
  paths: ['explainers/design/helios-design-system'],
  fits:
    'The base every look starts from, and the look for a post no pillar can lend anything to. ' +
    'Social posts use the dark stage; the white editorial ground is for the web and documents.',
  signature:
    'A charcoal stage lit like a premium product shot: a warm glow top right, a faint white light ' +
    'top left, a soft red bloom low. Orange (#FF5E1A) is the one accent, used where the eye should ' +
    'land, like the last line of a headline lit orange with a glow; green (#138510) is the second ' +
    'voice. Pragmatica Extended Bold in big, tight uppercase for headlines, Roboto for the rest, ' +
    'small tracked uppercase eyebrows. Lots of empty space, high contrast, calm easing with no ' +
    'bounce. Line icons only.',
  durableAssets: [
    {
      path: 'explainers/design/helios-design-system/assets/Helios-logo.png',
      what: 'the Helios sun mark with HELIOS inside, the only logo',
    },
    { path: 'app/fonts/PragmaticaExtended-Bold.otf', what: 'Pragmatica Extended Bold, the headline face' },
  ],
  never:
    'Never a cropped, covered, recoloured or inverted logo, or a gradient orb standing in for it. ' +
    'No emoji, no exclamation marks. No textures, grain, paper or foil, no purple-blue gradients, ' +
    'no transparent gradient text. Never stage and editorial in one frame.',
  madeWith: ['feed-slides', 'story-frames'],
  sourceOfTruth:
    'HELIOS/CODE/helios-design-system, copied into explainers/design/helios-design-system.',
  updated: '2026-12-04',
};

export default look;
