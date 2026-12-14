// Capability note: the Wild Card frame kit. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'wild-card-frame-kit',
  name: 'Wild Card frame kit',
  paths: [
    'lib/wild-card/generator/frame-kit.ts',
    'lib/wild-card/generator/materials.ts',
    'lib/wild-card/generator/render.ts',
    'lib/wild-card/generator/composer.ts',
    'lib/wild-card/generator/critters.ts',
    'lib/wild-card/generator/images.ts',
    'lib/wild-card/generator/assets.ts',
  ],
  makes:
    'Feed photos and carousel frames (1080×1350) laid out in HTML and rendered to PNG, built from any house look\'s materials: Pragmatica, Roboto or the Gochi Hand marker face; plain white, grid paper, orange or green floods, warm paper or the lit Helios stage; the Last Few Days cover type. It draws cards, comic panels, speech bubbles, line icons, full-frame pictures held on a focal point and scrims for words over them, and places critter scenes: one finished picture per frame or per panel, a lit room or one of seven outdoor places with up to four critters sharing it, full frame, square or wide, with an optional clear band for words.',
  strongAt:
    'Exact words, checked character for character. Type and grounds mixed from different looks in one post. Layered composites (photos, cut-outs and logos stacked for free). Every frame is rendered and measured: missing elements, overflow, edge margins, text under 26px, and words over a picture under 3:1 contrast. A seeded post\'s own pictures (Lucas\'s uploads about our own work) are placed directly where a row names one by number (Lucas\'s uploads), and offered to every other picture element first (frame-kit elements included; a miss is drawn as before), one vision pick each, before any stock photo, finder, search or generated picture.',
  weakAt:
    'Stills only: no motion or sound. Critters face front, hold one prop each and take only the world kit\'s moods and arm poses. Critter scenes are lit by day only, and a named room piece that does not fit beside the critters is left out, with a note. Drawing beyond CSS and inline SVG needs a picture tool. Layout rests on one composer pass and at most two fix rounds. A revision (write or design on a frame or the post) redraws around the post\'s own pictures. A frame\'s picture changes in a revision through find (an attached image, a link, or search words run through the photo bank, then the open archives, the best picked by vision) or generate (an AI picture from a brief, by the same picture maker as when the post is made); then the composer draws that frame again. A revision makes stills only. A frame can also be hand-edited as HTML (edit_html): the renderer draws that HTML as it is, with no composer, and later remakes keep it; its pictures are the post\'s asset files by path, so the files must be on the worker.',
  adaptable:
    'Any feed post shape. A new font, ground or type scale is one material (an id, its look and its CSS) in materials.ts; a new helper is CSS in the frame kit plus a line in its reference.',
  runs: 'In the helios-wild-card worker on the social VM (the night, seeds, "Make it", revise; the post lab still runs it on a laptop): headless Chromium renders the frames and the critter scenes, free; the composer is one Sonnet call per post plus its fix rounds.',
  reuse: 'Through the Wild Card post generator (makeAssets, composePost, renderFrames); framePage and renderFrames render any HTML frame at feed size.',
  updated: '2026-12-14',
};

export default note;
