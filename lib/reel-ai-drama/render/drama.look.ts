// Look note: Reel AI Drama. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this look is for, what makes it
// recognisable, its durable assets or what breaks it, update this note in the same change and set
// `updated`. The Real Case and earlier news kits were earlier versions of this look.
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'ai-drama',
  name: 'Reel AI Drama (documentary)',
  paths: [
    'explainers/reel-ai-drama/kit/FRAME.md',
    'explainers/reel-ai-drama/kit/components',
    'explainers/reel-ai-drama/kit/hooks',
    'explainers/reel-ai-drama/kit/textures',
    'explainers/reel-ai-drama/kit/close.js',
    'explainers/reel-ai-drama/kit/stage-layout.js',
  ],
  fits:
    'True stories about the people and events of the AI world, told like a documentary, and any ' +
    'post that pieces together what happened from real evidence.',
  signature:
    'Real media is the base: photos, pages, posts, documents and maps full screen with a ' +
    'documentary grade, moving grain and a vignette. For a moment the story can move onto a tool: ' +
    'a cork board with pinned cards and red string (also an opening hook), a whiteboard in marker, a newspaper front page ' +
    'with a halftone photo, or a collage of torn-paper cutouts of real photos on kraft or charcoal. ' +
    'Marker marks drawn around heads give expression. Helios carries the words: Pragmatica ' +
    'Extended for names and numbers, Roboto for roles, warm paper white with orange for the one ' +
    'detail. It closes on white with the logo and a handwritten series name.',
  durableAssets: [
    {
      path: 'explainers/reel-ai-drama/kit/textures',
      what: 'the cork, dry-erase, paper, ink and grain textures',
    },
    { path: 'explainers/reel-ai-drama/kit/Helios-logo.png', what: 'the Helios logo for the close' },
  ],
  never:
    'Never real and drawn media in one frame, never a change to what a photo shows, and nothing ' +
    'drawn that could pass for a real photo. Never a recoloured logo. No pin or fastener on a ' +
    'face, no silhouette for a named person, no sound implying something that was never recorded.',
  madeWith: [
    'documentary-frame-kit',
    'story-media-harvest',
    'page-screenshots',
    'cutouts-and-drawings',
    'logo-bank',
    'video-finder',
  ],
  updated: '2026-12-10',
};

export default look;
