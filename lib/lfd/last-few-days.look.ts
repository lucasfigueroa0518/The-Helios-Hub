// Look note: Last Few Days. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this look is for, what makes it
// recognisable, its durable assets or what breaks it, update this note in the same change and set
// `updated`.
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'last-few-days',
  name: 'Last Few Days (news in a feed carousel)',
  paths: ['lib/lfd', 'lib/social/render/lfd-meme-box.ts', 'lib/social/render/SlideTemplate.tsx'],
  fits:
    'News in the feed: a recap of the last few days of AI news, and any feed post whose job is to ' +
    'tell people what just happened.',
  signature:
    'A cover that hooks: the top is a picture (a mosaic of real news photos, a photoreal AI scene ' +
    'or a meme), the bottom a huge uppercase Pragmatica hook whose last line is lit orange, under ' +
    'a thin HELIOS rule, with a small "Trending in AI" kicker. Inside, one story per slide: a short ' +
    'setup, a headline, a quiet body line and one media card with a deep shadow and warm corner ' +
    'light. The key phrase is orange and names are green. The ground is the premium dark stage, and ' +
    'its colour rotates post to post (black, green, orange, white).',
  durableAssets: [
    {
      path: 'lib/social/render/assets/logos',
      what: 'company logos on a warm paper plate, never tinted',
    },
  ],
  never:
    'Never a Helios pill or thumbnails, and never the same words as that day’s Morning ' +
    'Download. News photos are real; a logo never stands in for a photo. No tinting of logos or ' +
    'memes, and no quality words (cinematic, epic) in an AI cover prompt.',
  madeWith: ['feed-slides', 'ai-images', 'memes', 'news-photo-finder', 'logo-bank'],
  updated: '2026-12-04',
};

export default look;
