// Capability note: Explainers world kit. The Wild Card judge and post generator read it at run
// time (lib/capabilities). Keep it true: when a change to the files in `paths` alters what this can
// make, how well, its limits, how far it adapts or where it runs, update this note in the same
// change and set `updated`. Its two styles are house looks: tech-graphics.look.ts and
// critter-scenes.look.ts beside this file.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'explainers-world-kit',
  name: 'Explainers world kit (drawn and animated frames)',
  paths: ['explainers/world-kit', 'lib/explainers/render'],
  makes:
    'Illustrated or animated frames drawn in code: product UI in glass and gloss, Soft 3D objects ' +
    'and diagrams that show how something works; critter characters, drawn animals, sets and props ' +
    'for cartoon scenes; light and motion. Stills or short clips.',
  strongAt:
    'A consistent, premium drawn style with motion timed to sound, for scenes and mechanisms that ' +
    'cannot be photographed.',
  weakAt:
    'Draws no real people, photos or screenshots itself (those come from the photo and screenshot ' +
    'tools). Every frame is first written by a Claude agent, so each costs agent time; in a ' +
    'revision a frame\'s module can then be edited directly (edit_html: by hand, free, or by one ' +
    'scene-designer call) and is mounted as it is, with no agent rebuild. In a Wild Card ' +
    'post it draws only critter scenes, one still per frame; its glass, Soft 3D, diagrams and motion ' +
    'are made only in reels.',
  adaptable:
    'Anything that can be drawn: a single still, a carousel of stills or a short clip. AI Drama ' +
    'forked it once already for its documentary scenes.',
  runs:
    'HTML and JavaScript drawn in headless Chrome: a still is a capture of one moment, motion ' +
    'renders to MP4 through HyperFrames. Runs on the Social VM, where the Explainers and AI Drama ' +
    'workers already use it.',
  reuse:
    'Not a one-call tool yet: a Claude agent writes the frame from the kit and its reference ' +
    '(explainers/world-kit/KIT-REFERENCE.md), then it is rendered. Only the Explainers job does ' +
    'this today; the Explainer reel itself is never a Wild Card output. Revisions (Explainers and ' +
    'AI Drama) edit one frame\'s module, assets/frames/<id>.js, through edit_html; a hand-edited ' +
    'frame is mounted from its code and never rebuilt, and Explainers\' design now writes the ' +
    'module the same way instead of queueing the paid scene rebuild.',
  updated: '2026-12-13',
};

export default note;
