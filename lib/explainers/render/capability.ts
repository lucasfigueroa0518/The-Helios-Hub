// Capability note: Explainers world kit. The Wild Card judge and post generator read it at run
// time (lib/capabilities). Keep it true: when a change to the files in `paths` alters what this can
// make, how well, its limits, how far it adapts or where it runs, update this note in the same
// change and set `updated`. Its two styles are house looks: tech-graphics.look.ts and
// critter-scenes.look.ts beside this file.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'explainers-world-kit',
  name: 'Explainers world kit (drawn and animated frames)',
  paths: ['explainers/world-kit', 'lib/explainers/render', 'lib/explainers/reel-speed.ts'],
  makes:
    'Illustrated or animated frames drawn in code: product UI in glass and gloss, Soft 3D objects ' +
    'and diagrams that show how something works; critter characters, drawn animals, sets and props ' +
    'for cartoon scenes; light and motion. Stills or short clips.',
  strongAt:
    'A consistent, premium drawn style with motion timed to sound, for scenes and mechanisms that ' +
    'cannot be photographed.',
  weakAt:
    'Draws no real people, photos or screenshots itself (those come from the photo and screenshot ' +
    'tools). Every frame is written by a Claude agent, so each costs agent time. In a Wild Card ' +
    'post it draws only critter scenes, one still per frame; its glass, Soft 3D, diagrams and motion ' +
    'are made only in reels.',
  adaptable:
    'Anything that can be drawn: a single still, a carousel of stills or a short clip. AI Drama ' +
    'forked it once already for its documentary scenes.',
  runs:
    'HTML and JavaScript drawn in headless Chrome: a still is a capture of one moment, motion ' +
    'renders to MP4 through HyperFrames. Runs on the Social VM, where the Explainers and AI Drama ' +
    'workers already use it. Every Explainers reel is stored, reviewed and posted at 1.15× speed ' +
    '(picture and voice, pitch kept; lib/explainers/reel-speed.ts), so a reel runs about 13% shorter ' +
    'than its render; the project folder keeps the 1× render. After the render a code finish ' +
    '(lib/explainers/render/finish.ts) cuts out the AI 101 card (frame 3) so the definition runs ' +
    'straight into the scene, lays one approved hook sound on the first frame (rotating library, ' +
    'explainers/design/sfx/hooks.json) and masters the audio to -13 LUFS (lib/reels/loudness.ts). ' +
    'Energy layer (Explainers 5.0, iterations 5-6, 2026-12-17; in the render job: build.ts runs the hook director ' +
    'before frame 2 and layer.mjs before every sound pass; the remaster scripts reuse it): every frame but the close has two layers. Meaning: the builder\'s scene. Energy: code\'s layer ' +
    '(explainers/world-kit/hook.js), the same on every reel: a camera that lands, drifts and tilts in 3D, a ' +
    'snap zoom into each cut in, a landing from closer for each pull back, whips with motion blur, slow pushes, ' +
    'a punch in on every moment, light, rings, particles, sparkles and motion trails where each moment happens ' +
    '(spots from sync.mjs\'s motion measurement), a colour split on transitions, a camera bump on every word ' +
    'tick, soft foreground blurs for depth, and on each frame\'s peak a vignette and colour dip before it, then ' +
    'a colour pop, speed lines, a light sweep, a flash and a shake. Its sounds (layer.mjs, mixed by sound.mjs): ' +
    'a whoosh into every camera moment and a click as it lands, a pop or chime on moments left unvoiced, soft ' +
    'ticks on content words, a swell into each peak, a low hit, a chime and a sweep whoosh on it. Frame 2\'s ' +
    'moments come from one cached director call (lib/explainers/hook/planner.ts: 3-6 moments on words, ' +
    'techniques chosen for meaning, one peak; hook-plan.mjs enforces the hard rules); every other frame\'s ' +
    'come from its own events and shots (layer.mjs frameScore: impact/pop/sting/whoosh hits, shot changes, the ' +
    'last impact, else the last strongest late hit, as the peak). Video mode (scripts/explainers_remaster_video.ts) ' +
    'puts the same layer on a finished video, scored from measured motion, with the burned-in caption band ' +
    'kept still. Earlier iterations: generic moves on concept icons (every hook a flowchart), then the ' +
    'builder alone (clear but flat). Limits: a moment with no visible motion gets its accent mid-picture; ' +
    'video mode cannot separate the old mix, so its sounds go on top. ' +
    'Every scene shot (kit defaults, 2026-12-17): a camera move lands about 20% before the cut and ' +
    'holds; hops, slides, glances and flying objects hold their pull-back about 3 frames before ' +
    'launching; every sound is snapped to its rendered frame and a landing sound locks to the contact ' +
    'frame; the camera punches in 3% (settling in 0.2 s, at most one per 0.6 s) on each landing an ' +
    'object verb draws and on each impact, pop or sting the frame\'s sound plays.',
  reuse:
    'Not a one-call tool yet: a Claude agent writes the frame from the kit and its reference ' +
    '(explainers/world-kit/KIT-REFERENCE.md), then it is rendered. Only the Explainers job does ' +
    'this today; the Explainer reel itself is never a Wild Card output.',
  updated: '2026-12-17',
};

export default note;
