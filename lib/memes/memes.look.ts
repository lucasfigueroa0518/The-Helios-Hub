// Look note: memes. The Wild Card judge and post generator read it at run time (lib/capabilities).
// Keep it true: when a change here alters what this look is for, what makes it recognisable, its
// durable assets or what breaks it, update this note in the same change and set `updated`. The
// tool that makes memes is capability.ts beside this file.
import type { LookNote } from '@/lib/capabilities/types';

const look: LookNote = {
  id: 'meme-look',
  name: 'Memes',
  paths: ['lib/memes/render.ts', 'lib/memes/geometry.ts', 'lib/memes/fill.ts'],
  fits: 'A joke about the news that a known meme already tells.',
  signature:
    'A real meme template, whole and unedited, on a white letterbox, with labels in plain Inter ' +
    'Medium. A figure can stand for a company, labelled with its name and logo. No Helios ' +
    'branding: the meme looks like a meme.',
  durableAssets: [],
  never:
    'Never edit a figure or swap a face, never use a template against what it means, never brand ' +
    'it as Helios, and never a banned template.',
  madeWith: ['memes', 'logo-bank'],
  updated: '2026-12-04',
};

export default look;
