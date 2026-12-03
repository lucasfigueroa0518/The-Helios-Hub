import { box, noul } from '@typesafe-ai/sdk';

import { defineQuestionSet } from '@/lib/reels/jev/question-set';

/**
 * The picture net's eyes (visual audit 2026-12-01, BUILD-CONTRACT.md § C; Lucas: "leverage jev vision. It's cheap
 * and it provides deterministic vision"). One Jev call per sampled still of the rendered reel, inside a render a
 * human started (CLAUDE.md Rule 1): the still is the image in `state`, with the line heard over it and the shot it
 * belongs to. One yes/no question per glaring kind, read as a probability; code applies the thresholds, never the
 * model (lib/explainers/render/picture.ts visionFails). `where` locates the worst finding of a failing frame for the
 * fix brief: a second call, only on model `jev-preview` (the only model that answers `box`). Bump the version on any
 * wording change.
 */

/** What Jev is told about every still (the `context` field of the state). */
export const FRAME_VISION_CONTEXT =
  'This image is one still from a short vertical explainer video drawn in a clean cartoon style, as a viewer sees it on a phone. `line` is what the narrator says over this part of the video; `shot` describes what this shot is meant to show, and its main subject. The large narration words laid over the picture are the captions. Judge only what is visible in this still.';

export const FRAME_VISION_KINDS = [
  'subject_covered',
  'face_covered',
  'passes_through',
  'floating',
  'ghost',
  'edge_cut',
  'placeholder_bars',
  'caption_over',
  'absurd_scale',
] as const;
export type FrameVisionKind = (typeof FRAME_VISION_KINDS)[number];

/** Each kind's question and its yes and no outcomes. The yes outcome also names the problem in fix briefs and `where`. */
export const FRAME_VISION_QUESTIONS: Record<FrameVisionKind, { question: string; yes: string; no: string }> = {
  subject_covered: {
    question: 'Is the main subject of this shot partly or wholly hidden behind something laid over it, such as a panel, card, glow, label or another object?',
    yes: 'part of the shot’s main subject is hidden behind something drawn over it',
    no: 'The main subject is fully visible, or only something it naturally holds or stands behind passes in front of it.',
  },
  face_covered: {
    question: 'Is any character’s face, or one of its eyes, covered or cut by anything drawn over it, captions included?',
    yes: 'a character’s face or eye is covered or cut by something drawn over it',
    no: 'Every visible character’s eyes and face are clear, or there is no character. Glasses or wear that sits on the face by design do not count.',
  },
  passes_through: {
    question: 'Does any solid object pass through or sink into another solid object, where it should rest on it, stand in front of it or sit behind it?',
    yes: 'one solid thing passes through or sinks into another, as if one were inside the other',
    no: 'Every object rests on, stands in front of or sits behind the others, as solid things would.',
  },
  floating: {
    question: 'Does any object hang in the air with nothing holding it and nothing under it, where it should rest on a surface or be held?',
    yes: 'an object that should rest on a surface or be held floats, with nothing under it and nothing holding it',
    no: 'Everything rests on something or is held, or is meant to float: a label, an icon, a screen graphic, something that flies.',
  },
  ghost: {
    question: 'Does this still show two different pictures blended over each other, or a faded see-through copy of objects showing through the scene?',
    yes: 'two pictures show at once, or a faded copy of objects shows through the scene (a double exposure)',
    no: 'One clean picture. Motion blur from a fast camera move does not count.',
  },
  edge_cut: {
    question: 'Is the main subject of this shot, or any character, sliced by the edge of the frame so that a part a viewer needs is missing?',
    yes: 'the main subject or a character is cut by the frame edge, so a part a viewer needs is missing',
    no: 'The main subject and every character are whole inside the frame, or cropped only as a deliberate close framing with nothing a viewer needs cut away. Scenery may run past the edge.',
  },
  placeholder_bars: {
    question: 'Does the still show grey bars, lines or squiggles standing in for words that the line names or quotes, where a viewer would expect to read them?',
    yes: 'words the line names or quotes are drawn as placeholder bars instead of readable text',
    no: 'Any text the line names or quotes is readable, or none is shown. Bars standing for unimportant background text do not count.',
  },
  caption_over: {
    question: 'Do the captions sit on top of the main subject, a face, or text drawn in the scene?',
    yes: 'the captions cover part of the main subject, a face or text drawn in the scene',
    no: 'The captions sit over background or empty space, or no captions are shown.',
  },
  absurd_scale: {
    question: 'Is any object drawn at a size that makes no sense next to the things around it in the same scene, so a viewer would notice it as wrong?',
    yes: 'an object is drawn far too big or far too small for what it is, next to what stands beside it',
    no: 'Sizes look plausible for the scene, or the difference is a clear, deliberate close view.',
  },
};

const ask = (k: FrameVisionKind) => noul(FRAME_VISION_QUESTIONS[k].question, { true: `Yes: ${FRAME_VISION_QUESTIONS[k].yes}.`, false: FRAME_VISION_QUESTIONS[k].no });

export const FRAME_VISION = defineQuestionSet({
  id: 'explainers-frame-vision',
  version: 'explainers-frame-vision-v1',
  questions: {
    subject_covered: ask('subject_covered'),
    face_covered: ask('face_covered'),
    passes_through: ask('passes_through'),
    floating: ask('floating'),
    ghost: ask('ghost'),
    edge_cut: ask('edge_cut'),
    placeholder_bars: ask('placeholder_bars'),
    caption_over: ask('caption_over'),
    absurd_scale: ask('absurd_scale'),
    where: box('The smallest region of the image that shows the problem described in `find`.'),
  },
});

/** The nine yes/no questions, asked together on every still (one call). */
export const FRAME_VISION_CHECKS = Object.fromEntries(FRAME_VISION_KINDS.map((k) => [k, FRAME_VISION.questions[k]])) as { [K in FrameVisionKind]: (typeof FRAME_VISION.questions)[K] };
/** The box question, asked alone on the worst still of a failing frame (model FRAME_VISION_BOX_MODEL). */
export const FRAME_VISION_WHERE = { where: FRAME_VISION.questions.where };
export const FRAME_VISION_BOX_MODEL = 'jev-preview';

/**
 * Code-held thresholds: a still fails a kind when Jev's probability of yes is at least this. Below one half on
 * purpose: a "partly" or "unclear" answer (a probability near the middle) counts as a failure, never a pass
 * (BUILD-CONTRACT.md § C Gate). Uncalibrated until the first live pass on the four audited reels; tune here only.
 */
export const FRAME_VISION_FAIL_AT: Record<FrameVisionKind, number> = {
  subject_covered: 0.4,
  face_covered: 0.4,
  passes_through: 0.4,
  floating: 0.4,
  ghost: 0.4,
  edge_cut: 0.4,
  placeholder_bars: 0.4,
  caption_over: 0.4,
  absurd_scale: 0.4,
};

/** The fix-brief name of each kind. */
export const FRAME_VISION_LABEL: Record<FrameVisionKind, string> = {
  subject_covered: 'subject covered',
  face_covered: 'face covered',
  passes_through: 'object through object',
  floating: 'floating object',
  ghost: 'ghost / double exposure',
  edge_cut: 'cut by the frame edge',
  placeholder_bars: 'placeholder bars for named words',
  caption_over: 'caption over the content',
  absurd_scale: 'absurd scale',
};
