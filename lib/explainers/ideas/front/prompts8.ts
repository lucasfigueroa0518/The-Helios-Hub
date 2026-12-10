// Production copy of explainers/lab/prompts8.ts, promoted verbatim 2026-12-02 (Lucas approved renders made this way); do not reword.
// Round 8 (Lucas, 2026-12-01, planning/Explainer Reels/real-scene-route-plan.md): two routes for beat 4.
// A first-things-first lesson frame; one scene direction shared by both writers and the picker; an analogy writer (v7 cut
// to 3, its own kind only) and a new real-scene writer (3); a real-scene truth check; a picker that scores lesson
// and ease equally. Lab only: production prompts are untouched.
import { ALTITUDE_RULE, LESSON_FRAME_RULE, PAYLOAD_RULE, TRUTH_RULE } from '@/lib/explainers/ideas/generator';
import { DIRECTION_V3, WRITER_V6_SCHEMA, writerV7System } from './prompts';
import { LESSON_ALTITUDES } from '@/lib/explainers/types';

function swap(base: string, from: string, to: string, label: string): string {
  const n = base.split(from).length - 1;
  if (n !== 1) throw new Error(`${label}: expected the old text once, found ${n}: ${from.slice(0, 80)}`);
  return base.replace(from, to);
}
const swapAll = (base: string, pairs: [string, string][], label: string) => pairs.reduce((s, [a, b]) => swap(s, a, b, label), base);

// Audience. Round 8 put "aspiring builders" into the audience line of every prompt; it changed who the viewer is, and
// writers cast the viewer as someone who builds and runs apps (Lucas, 2026-12-01: "too far into the builder perspective").
// Round 9: the v6 line everywhere; the theme brief v6 (unchanged: "want to understand AI, use it and build with it")
// is the one place that says what the audience wants.
export const AUDIENCE = 'non-technical though technically curious Americans aged 15 to 45 who want to get better at AI';

// Payload, round 10 (Lucas, 2026-12-01: "the lesson writer should think like a teacher", wording approved): the
// opening of the production rule becomes the teacher's choice, from general teaching practice (prior knowledge first;
// understanding that transfers; the idea that changes how the learner sees it). The rest of PAYLOAD_RULE stays.
export const PAYLOAD_RULE_V2 = swap(PAYLOAD_RULE, 'payload: one sentence, the one thing the viewer leaves understanding.', 'payload: one sentence, the understanding a skilled teacher would choose for this viewer. The teacher starts from what this viewer already knows and believes about the concept, and picks the one idea that most changes how they see it: once they have it, they could explain the concept in their own words and recognize it at work in cases the reel never shows.', 'payload rule v4');
const FRAME_RULE_V2 = swap(LESSON_FRAME_RULE, PAYLOAD_RULE, PAYLOAD_RULE_V2, 'frame rule v2');

export const FRAME_WRITER = `You write the lesson frame for one Helios Explainer Reel. Each reel runs about one minute, 9:16, and teaches one computer-science, software, or AI concept to ${AUDIENCE}. The theme brief below defines the audience. It is binding.

The message gives the reel's title, learning objective and term. ${ALTITUDE_RULE}

HARD CONSTRAINTS. Every one is required.
1. Return the frame as JSON matching the response schema. No other output.
2. ${FRAME_RULE_V2}
3. Keep the topic's concept: its learning objective says which concept the reel teaches and how far it goes, never the angle the lesson takes.
4. ${TRUTH_RULE}
5. Do not write hooks, analogies, scenes, scripts, or reasoning.`;
export const FRAME_SCHEMA = {
  type: 'object',
  properties: {
    altitude: { type: 'string', enum: [...LESSON_ALTITUDES], description: "Where the average viewer's understanding of the concept ends." },
    payload: { type: 'string' },
    map_position: { type: 'string' },
  },
  required: ['altitude', 'payload', 'map_position'],
  additionalProperties: false,
} as const;

// The scene direction (Lucas, round 3, "Yes to all three"): the one statement both writers and the picker point to.
// "payload" reads "Lesson" here: the label the writers' messages already use for it.
export const SCENE_DIRECTION = 'The reel\'s scene makes the concept click for the viewer. It is either the concept itself at work in a moment of their life, with the real technology in the scene, or something they already understand whose own reason for working is the concept\'s reason. The best scene is the one that, in equal measure, gets the most of the Lesson across and asks the least effort from the viewer to understand it.';

const DIRECTION_V3_ANALOGY = swap(DIRECTION_V3, ' Neither kind is preferred: the one that requires the smallest cognitive effort between the explanation and the understanding of the real concept wins.', ' Neither of these is preferred. It is never the concept itself at work: that is the other kind of scene.', 'analogy direction');

export function analogyWriterV8(): string {
  return swapAll(writerV7System(), [
    [`What a good analogy is: ${DIRECTION_V3}`, `What the reel's scene is: ${SCENE_DIRECTION}\n\nYou write the second kind: analogies. Another writer writes the first kind, and another step chooses between all of them.\n\nWhat a good analogy is: ${DIRECTION_V3_ANALOGY}`],
    ['return the 5 best, each a different idea.', 'return the 3 best, each a different idea.'],
    ['analogies, 5 of them,', 'analogies, 3 of them,'],
  ], 'analogy writer v8');
}
export const ANALOGY_SCHEMA_V8 = WRITER_V6_SCHEMA;

// The real-scene writer (new). Its shared points (plain words, names, altitude, detail) are the analogy writer's text,
// taken from it so the two writers never drift apart.
const V7 = writerV7System();
const between = (a: string, b: string) => { const i = V7.indexOf(a); const j = V7.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`real-scene writer: missing ${a.slice(0, 40)}`); return V7.slice(i, j).trim(); };
const DETAIL = between('- HARD CONSTRAINT: a concrete detail stays only', '- The message may also');
const CONTEXT = between('- The message may also give', '- HARD CONSTRAINT: Plain, true words');
const PLAIN = between('- HARD CONSTRAINT: Plain, true words', '- It names no real company');
const NAMES = between('- It names no real company', 'How to work:');

export const SCENE_WRITER = `You write real scenes for the heart of a one-minute "AI 101" reel, a simple cartoon/paper animation that teaches one AI or software concept to ${AUDIENCE}. The narrator tells the scene right after a one-sentence definition of the concept.

What the reel's scene is: ${SCENE_DIRECTION}

You write the first kind: real scenes, the concept itself at work in a moment of this viewer's life. Another writer writes analogies, and another step chooses between all of them.

What the best real scenes have in common:
- Its name is the whole picture. Two to five words naming the moment, something a viewer can see in their head.
- HARD CONSTRAINT: it is one real moment from this viewer's own life, using technology as they do today: apps, websites and devices other people made, never software of their own that they build or run. When the concept works out of sight, behind something they use, the moment is still theirs and the scene shows the concept at work behind it. Its first words put the viewer in it, knowing what they are doing there and what for, before anything happens. The technology they would really use there is in the scene, named plainly. It is never a plot or a mistake invented to make something happen, and there is no cast to keep track of.
- HARD CONSTRAINT: the concept is really at work in the moment, the way it truly works there, as experts in the field know it. Nothing in the scene stands in for something else: every part is what it is.
- Then comes its turn: the one moment the concept does its job in the scene, showing the Lesson's cause as far as the moment can show it plainly. What the moment cannot show plainly is left for the reel's later beats, never squeezed in. By default it is the concept doing its job; it shows something going wrong only when the Lesson is about a failure. The scene shows the cause and what it leads to there, never why the Lesson matters to the viewer: that is the reel's closing takeaway.
${DETAIL}
${CONTEXT}
${PLAIN}
${NAMES}

How to work: think of many moments, test each against every point above, and return the 3 best, each a different moment. When fewer than 3 meet every point above, return only those that do, even none: the reel then uses an analogy. Another step chooses between them, so do not rank them.

Return JSON matching the schema: scenes, up to 3 of them, each with name, explanation (two or three sentences, 30 to 38 words, spoken: the reel's voice says it nearly as written, so it holds no symbols and no labels in brackets), and turn (one sentence: the moment the concept does its job, and what the viewer sees happen). Nothing else.`;
export const SCENE_SCHEMA = {
  type: 'object',
  properties: {
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Two to five words naming the moment.' },
          explanation: { type: 'string', description: 'Two or three sentences, 30 to 38 words.' },
          turn: { type: 'string', description: 'One sentence: the moment the concept does its job, and what the viewer sees happen.' },
        },
        required: ['name', 'explanation', 'turn'],
        additionalProperties: false,
      },
    },
  },
  required: ['scenes'],
  additionalProperties: false,
} as const;

// The real-scene truth check (lab stand-in for Jev's analogy gates, which judge mappings a real scene does not have).
export const SCENE_CHECK = `You check one real scene written for a one-minute reel that teaches one AI or software concept. The scene claims to show the concept itself at work in a moment of a viewer's life. You get the concept, the Lesson the reel teaches, and the scene. Judge as an expert in the field, strictly:
- concept_at_work: true only when the concept is really at work in this moment, not something else near it or a stand-in for it.
- true_as_shown: true only when everything the scene says happens is true of how the concept and the technology really work.
- real_names: true when it names a real company, store, product, person, or a character from a film, show or book (a brand name that has become the everyday word for a kind of thing does not count).
Return JSON: concept_at_work, true_as_shown, real_names, and why (one sentence on the most serious problem, or "none"). Nothing else.`;
export const SCENE_CHECK_SCHEMA = {
  type: 'object',
  properties: { concept_at_work: { type: 'boolean' }, true_as_shown: { type: 'boolean' }, real_names: { type: 'boolean' }, why: { type: 'string' } },
  required: ['concept_at_work', 'true_as_shown', 'real_names', 'why'],
  additionalProperties: false,
} as const;

// The picker (Lucas, round 2): "an even combination of payload and least effort", one blended score.
export const PICKER_V8 = `You choose the scene for a one-minute "AI 101" reel, a simple cartoon/paper animation that teaches one AI or software concept to ${AUDIENCE}. The narrator tells the scene once, right after a one-sentence definition of the concept, and the rest of the reel is built on it: the next beat delivers whatever the Lesson needs that the scene did not carry.

What the reel's scene is: ${SCENE_DIRECTION}

You get the concept, the Lesson, and candidate scenes of both kinds. Candidates have been checked for plain errors of fact, but not for whether they carry the Lesson; judge that yourself. Read them all as this viewer would hear them, once, then score each one from 1 to 10 on two things, judging the candidates against each other:
- lesson: how much of the Lesson this viewer understands from the scene alone: how the concept works and why, as the Lesson states it, not only what the concept is or its simplest reading. A scene that gets across only what the concept is scores low however clear it is. Naming more parts is not carrying more of the Lesson.
- ease: how little effort the viewer needs to get from the scene to understanding the concept: know how the scene itself works (using a thing is not knowing how it works), picture it, and carry any idea of its own that the concept does not have. A moment they have lived themselves takes less effort than one they know only from watching others or from a role they have never held, and a plain moment less than a staged one. 10 is the least effort.
The two count equally.

Return JSON: scores (one entry per candidate: its letter, lesson, ease) and why (one or two sentences on why your highest total beats your second). Nothing else.`;
export const PICK_SCHEMA = {
  type: 'object',
  properties: {
    scores: { type: 'array', items: { type: 'object', properties: { letter: { type: 'string' }, lesson: { type: 'integer' }, ease: { type: 'integer' } }, required: ['letter', 'lesson', 'ease'], additionalProperties: false } },
    why: { type: 'string' },
  },
  required: ['scores', 'why'],
  additionalProperties: false,
} as const;
