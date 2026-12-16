// Capability note: AI Drama frame kit. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`. Its look is the house look in drama.look.ts beside this file.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'documentary-frame-kit',
  name: 'AI Drama frame kit (documentary frames)',
  paths: [
    'explainers/reel-ai-drama/kit',
    'lib/reel-ai-drama/render/compile.ts',
    'lib/reel-ai-drama/render/make.ts',
    'lib/reel-ai-drama/render/assemble.ts',
    'lib/reel-ai-drama/render/video.ts',
    'lib/reel-ai-drama/reel-speed.ts',
  ],
  makes:
    '9:16 documentary frames and the reels built from them: real photos, pages, posts, documents ' +
    'and maps full screen with a documentary grade; moments staged on a cork board, a whiteboard ' +
    'or a newspaper front page; collages of real cutouts on kraft or charcoal grounds; drawn ' +
    'scenes; big numbers and stats; lower thirds; nine code-drawn opening hooks (Crime Board: cards pinned to cork and strung together, added 2026-12-10), each resting for a few reels after it runs so no one hook opens every reel, and the brand ' +
    'close. The gallery saves any frame as a still.',
  strongAt:
    'Telling a true story with real media: placing photos, logos and screenshots so they read at ' +
    'a glance (a stage solver measures each picture and does the geometry), and giving real ' +
    'material a tactile case-file feel without changing what it shows.',
  weakAt:
    'Built for 1080x1920 video; a 4:5 feed post means re-laying the stage. Very tall phone ' +
    'screenshots still crop awkwardly. It only stages media that exists or a drawn asset; drawn ' +
    'assets read as illustration, never as a photo, and real and drawn media never share a frame.',
  adaptable:
    'A director model plans each frame from the kit guide (FRAME.md) and code builds it, so any ' +
    'story its treatments fit works; a new kind of frame means a new treatment in the kit.',
  runs:
    'Social VM (helios-social-worker) in the nightly AI Drama runs, in headless Chromium and ' +
    'ffmpeg. The gallery renders stills locally with no model or network. Every reel is stored, ' +
    'reviewed and posted at 1.1× speed (picture and voice, pitch kept; lib/reel-ai-drama/reel-speed.ts), ' +
    'so it runs about 9% shorter than its render; the project folder keeps the 1× render.',
  reuse:
    'The treatments and stage solver are general, but today they are driven by the AI Drama ' +
    'storyboard: another use means writing a storyboard in its format.',
  updated: '2026-12-16',
};

export default note;
