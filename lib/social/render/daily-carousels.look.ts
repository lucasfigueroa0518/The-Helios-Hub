// Look note: daily news carousels. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this look is for, what makes it
// recognisable, its durable assets or what breaks it, update this note in the same change and set
// `updated`. The tool that draws it is capability.ts beside this file.
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'daily-carousels',
  name: 'Daily carousels (one or two stories explained)',
  paths: [
    'lib/social/render/SlideTemplate.tsx',
    'lib/social/render/drafts',
    'lib/social/render/layout-rotation.ts',
    'app/social/render/preview/preview.css',
  ],
  fits:
    'One or two stories explained in a feed carousel, slide by slide, ending on a follow slide.',
  signature:
    'A near-black canvas (or a green, orange or white theme) with wide margins. Pragmatica ' +
    'headlines, Roboto body, Roboto Mono for attribution. Orange marks the hook once; green marks ' +
    'the turn. A quiet HELIOS wordmark, and a large faint line icon behind the words when there is ' +
    'no photo. Each slide is one kind (cover, text, landing, stat, split stat, quote, image, ' +
    'follow), and the kinds rotate so no two posts look alike.',
  durableAssets: [
    {
      path: 'lib/social/render/assets/reference-look.png',
      what: 'the reference slide every carousel is held to',
    },
  ],
  never:
    'Never below the type floors (headline 44px, body 28px). No new fonts or accent colours, no ' +
    'purple, no grain. Text over a photo always sits on a scrim, faces only in their own region, ' +
    'and no word is broken across lines.',
  madeWith: ['feed-slides', 'verified-photo-finder', 'news-photo-finder', 'logo-bank'],
  updated: '2026-12-04',
};

export default look;
