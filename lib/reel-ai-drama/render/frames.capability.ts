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
    'lib/reel-ai-drama/render/energy.ts',
    'explainers/reel-ai-drama/kit/energy.js',
    'explainers/reel-ai-drama/kit/hooks',
  ],
  makes:
    '9:16 documentary frames and the reels built from them: real photos, pages, posts, documents ' +
    'and maps full screen with a documentary grade; moments staged on a cork board, a whiteboard ' +
    'or a newspaper front page; collages of real cutouts on kraft or charcoal grounds; drawn ' +
    'scenes; big numbers and stats; lower thirds; twelve live code-drawn opening hooks (2026-12-18), each a soft template: a fixed shape, look and sound, with the story filling its pictures, names, short on-screen labels the director copies from the script (code drops any it can\'t find there) and when each event lands, from the spoken words. The hook builds through the whole opening line and lands its hit on the line\'s payoff, however late (2026-12-17); a named person or company\'s picture lands on their name (code moves it there, and drops a hook whose names can\'t fall in its scene\'s order). Projector Slides (slides clack onto an old screen; the camera goes through it on the hit) and Wall of Screens (32 old sets power on, then share one picture or go dark); and ten scenes, real lit places on Higgsfield plates (kit/hooks/scenes/): Fight Night, Courtroom, Boardroom, Departures, Trading Floor (its counter shows only the opening words\' own figure), Server Hall, Home Movie, Coin Toss, Lock Screen and Interrogation. Scene pictures are laid by one fit (scenes/fit.js): faces and logos whole, soft pictures on their own blur, lit to the room. They share a documentary grade, punch, flash, grain and vignette; text sits in the middle of the frame (names on the photo with a soft shadow, never a band; a person the director marks `known: false` gets their role, never their name, 2026-12-18), shrinks to fit and comes only from the inventory, the opening words and the checked labels. Eighteen older hooks are retired (code kept so old reels recompile). Code picks a scene, then the plates pair, when the director names none; with nothing qualifying, one confirmed photo of a person lands as an Interrogation print, else frame 1 renders from its blueprint. Hooks rotate evenly (balancedOptions, last 40 reels) and rest after running, and the brand ' +
    'close. Every frame after the hook carries the rest-of-reel energy layer (code, 2026-12-17): camera punches on each cut and frame start, a hard landing with a flash and a small shake on each act turn (the frame before builds into it), a mid-reel reset with a light sweep at 20–25 s as viewed, a warm glow on the reveal, and small bumps on the music\'s beat and on counted numbers. The gallery saves any frame as a still.',
  strongAt:
    'Telling a true story with real media: placing photos, logos and screenshots so they read at ' +
    'a glance (a stage solver measures each picture and does the geometry), and giving real ' +
    'material a tactile case-file feel without changing what it shows. A recreated document or post is drawn whole inside its ' +
    'piece\'s box, its marks on its own words, and a frame whose words still leave the screen after its recompile ships held ' +
    'still (or unmarked), never with its words unseen.',
  weakAt:
    'Built for 1080x1920 video; a 4:5 feed post means re-laying the stage. Very tall phone ' +
    'screenshots still crop awkwardly. A hook\'s roles, titles and steps exist only when the director copies them from the ' +
    'script, so a code-chosen hook prints every name (unknown people\'s too) and the charged words alone; a logo stands for itself; Trading Floor needs the figure ' +
    'written with digits. The energy layer scales the whole frame, words included, but never blurs, splits or doubles them; its ' +
    'cuts come from a browser measurement (else the storyboard\'s shot words), and the close carries no picture layer. It only stages media that exists or a drawn asset; drawn ' +
    'assets read as illustration, never as a photo, and real and drawn media never share a frame. Export-only remasters ' +
    '(remaster_bare) rebuild the frame clock from Whisper\'s words and the cuts, and their hook uses only re-fetched pictures.',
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
  updated: '2026-12-17',
};

export default note;
