// Production copy of explainers/lab/prompts11.ts, promoted verbatim 2026-12-02 (Lucas approved renders made this way); do not reword.
// Round 14 (Lucas, 2026-12-01): "what to teach" rebuilt per planning/Explainer Reels/what-to-teach-inventory.md.
// Theme brief v7 (lab), the idea writer v5 (coverage line instead of an "Explain…" objective, the teacher rule with
// the mixed-room line and the new shape, no altitude, map position = the best real example), and both writers with
// the tension line and "the Lesson's idea" in place of its cause. Lab only: production prompts are untouched.
import { IDEA_GENERATOR_INSTRUCTIONS, LESSON_FRAME_RULE, REEL_SHAPE, TERM_RULE, TRUTH_RULE } from '@/lib/explainers/ideas/generator';
import { BUCKET_IDS } from '@/lib/explainers/ideas/coverage';
import { writerV7System } from './prompts';
import { AUDIENCE, SCENE_DIRECTION } from './prompts8';

function swap(base: string, from: string, to: string, label: string): string {
  const n = base.split(from).length - 1;
  if (n !== 1) throw new Error(`${label}: expected the old text once, found ${n}: ${from.slice(0, 80)}`);
  return base.replace(from, to);
}
const swapAll = (base: string, pairs: [string, string][], label: string) => pairs.reduce((s, [a, b]) => swap(s, a, b, label), base);

// ── Theme brief v7 (round 13): bans topic types, not angles; the reel shape is the current reel; no "teach the
// mechanism" (the teacher rule owns what to teach); no route-steering notes; no paired-term example.
export const REEL_SHAPE_V2 = 'a one-line definition as the anchor, one scene that makes the concept click, one of its best real examples, and what it means for the viewer';
export function themeBriefV7(v6: string): string {
  return swapAll(v6, [
    ['A topic is suitable only if it can be explained accurately in about a minute with one curiosity gap, one plain definition, one well-known everyday situation whose turn shows the payload, that can carry the reel, one tiny real example, and one real-world application.', `A topic is suitable only if it can be explained accurately in about a minute with ${REEL_SHAPE_V2}.`],
    ['Use a plain-spoken, authoritative tone. Teach the underlying mechanism, not just a definition. Avoid hype,', 'Use a plain-spoken, authoritative tone. Avoid hype,'],
    ['— One mechanism, easy analogy, clear request/response example.', '— One concept with a clear request and response.'],
    ['— Single integration concept with a strong real-world analogy.', '— Single integration concept.'],
    ['8. What is authentication vs. authorization? — A narrow comparison that fits naturally into one thought.', '8. Why do websites store your password scrambled? — One concept with one clear reason.'],
  ], 'theme brief v7');
}

// ── Real names (round 15, Lucas 2026-12-01): companies, products, apps and services may be named, with lasting
// facts only; never real people or fictional characters. One home; the idea writer and both writers use it.
export const REAL_NAMES_RULE = 'Real companies, products, apps and services may be named, and what is said of them is only what is lasting and well known about what they do: never a version, a deal between companies, a price or a number that can change. No real person is named, and no character from a film, show or book.';

// ── The lesson frame v3 (rounds 10–13).
export const LESSON_FRAME_RULE_V3 = `payload, map_position: the lesson frame. A reel teaches understanding, not a definition. The definition is one line, an anchor; the frame says what the reel teaches.
   - payload: one sentence, the understanding a skilled teacher would choose for this viewer. The teacher starts from what this viewer already knows and believes about the concept, and picks the one idea that most changes how they see it: once they have it, they could explain the concept in their own words and recognize it at work in cases the reel never shows. The audience spans every level: build only on what nearly everyone in it already knows, saying in plain words anything else the idea needs, and choose an idea still worth knowing to someone who already knows the word. Say the idea as the viewer could say it back, in plain words, with why it matters to them inside that same idea: what this concept itself does or explains in their world. It is one claim, about this concept alone, with nothing joined on after it: it rests on no other concept\'s workings, and it is true in every case of the concept, never only one app or case of it. It holds no example of its own and is never the definition restated. It is 45 words or fewer.
   - map_position: 1 to 2 sentences: the best real example of the payload's idea at work, chosen only for how clearly it shows that idea in something this viewer knows: a real moment, app or thing in their own life, and/or the technology it belongs to. Name a specific place, never a category. It is one case of the idea, not its whole scope. ${REAL_NAMES_RULE}`;

export const IDEA_WRITER_V5 = swapAll(IDEA_GENERATOR_INSTRUCTIONS, [
  ['the tone, the banned angles, and what counts as a duplicate.', 'the tone, the topic types it rules out, and what counts as a duplicate.'],
  [`2. Each idea teaches exactly one complete thought that fits one minute with ${REEL_SHAPE}.`, '2. Each idea teaches exactly one complete thought that fits the one-minute reel the brief describes.'],
  ['5. topic_scope: one sentence that states the exact learning objective, beginning with "Explain".', '5. topic_scope: one sentence saying what this reel covers and where it stops. It sets the reel\'s ground, never the lesson\'s angle: the payload chooses the angle. It may overlap neighbouring topics; every reel is complete on its own.'],
  [`7. ${LESSON_FRAME_RULE}`, `7. ${LESSON_FRAME_RULE_V3}`],
  ['9. Never take an angle the brief bans.', '9. Never write a topic of a type the brief rules out.'],
  ['Do not write hooks, analogies, scripts, scores, or reasoning.', 'Do not write hooks, analogies, scenes, scripts, scores, or reasoning.'],
], 'idea writer v5');
void TERM_RULE; void TRUTH_RULE; // both stay inside IDEA_GENERATOR_INSTRUCTIONS unchanged

export const IDEAS_SCHEMA_V5 = {
  type: 'object',
  properties: {
    ideas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          topic_title: { type: 'string', description: 'Viewer-facing title or question, 12 words or fewer.' },
          topic_scope: { type: 'string', description: 'One sentence: what this reel covers and where it stops.' },
          term: { type: 'string', description: 'The exact name of the one concept the reel defines, 1 to 4 words.' },
          bucket: { type: 'string', enum: [...BUCKET_IDS], description: 'The id of the bucket the idea belongs to.' },
          payload: { type: 'string', description: "One sentence: the teacher's one idea, as the viewer could say it back, and why it matters to them." },
          map_position: { type: 'string', description: "1 to 2 sentences: the best real example of the payload's idea at work, a specific place." },
        },
        required: ['topic_title', 'topic_scope', 'term', 'bucket', 'payload', 'map_position'],
        additionalProperties: false,
      },
    },
  },
  required: ['ideas'],
  additionalProperties: false,
} as const;

// ── The two writers (round 13): the tension line (approved, "fabricated"), absorbing each writer's older "never a
// plot or a mistake invented…" clause; "the Lesson's idea" in place of its cause; no altitude.
export const TENSION = 'The scene pulls the viewer forward: they always know what they are looking at, and from its first words they want to know what happens, which its turn pays off. The pull comes from whatever this scene and the Lesson\'s idea naturally hold, never from a plot or problem fabricated around them.';
// Known ground (Lucas, 2026-12-01: what matters is HOW another concept is included; "finesse this logic into the
// writing expertly"): both writers' plain-words rule (the scene writer takes PLAIN from the analogy base, so once), extended from words to ideas and facts.
const PLAIN_ANCHOR = 'after one plain line says what it is.';
export const KNOWN_GROUND = 'The same holds for ideas and facts. The viewer knows what nearly everyone knows and what this scene has said. Anything else a moment needs (another concept, how something works, what is true or expected) is given in a few plain words where it is needed, or the scene uses a moment that does not need it.';
const CONTEXT_OLD = '- The message may also give the reel\'s title and the viewer\'s Altitude (how well they already know the concept). They are context for who is listening; the Lesson already says what this viewer leaves understanding.';
const CONTEXT_NEW = '- The message may also give the reel\'s title and what it covers. They are context; the Lesson already says what this viewer leaves understanding.';

function writerV7Base(): string {
  return swapAll(writerV7System(), [
    [CONTEXT_OLD, CONTEXT_NEW],
    ['Then comes its turn, the one moment that shows the Lesson\'s cause.', `Then comes its turn, the one moment that shows the Lesson's idea. ${TENSION}`],
    [' It is never a plot or a mistake invented to make something happen.', ''],
    ['- It names no real company, store or product, no real person, and no character from a film, show or book. A brand name that has become the everyday word for a kind of thing is fine, and so is the concept\'s own name.', `- ${REAL_NAMES_RULE} The concept\'s own name is always fine.`],
    ['it shows the one cause and leaves other steps out rather than getting them wrong.', 'it shows the Lesson\'s idea and leaves other steps out rather than getting them wrong.'],
    ['- HARD CONSTRAINT: the turn happens for the same reason the Lesson gives (the learning objective when there is no Lesson), so seeing why it happens in the situation is seeing why it happens in the concept. The scene shows the cause and what the turn leads to there,', '- HARD CONSTRAINT: what makes the turn happen is what makes the Lesson\'s idea true, so seeing why it happens in the situation is seeing why the idea holds in the concept. The scene shows the idea at work and what the turn leads to there,'],
    // Anti-drift (Lucas, 2026-12-01: naming failure "can actually lead to things drifting into failures"): no failure wording.
    [' By default it is the thing doing its job, so its core qualities show; it shows something going wrong only when the Lesson is about a failure.', ` It is the thing doing what the Lesson says the concept does, so its core qualities show.`],
    [PLAIN_ANCHOR, `${PLAIN_ANCHOR} ${KNOWN_GROUND}`],
  ], 'writer v7 base');
}

// The analogy writer v9: v8's changes (prompts8.analogyWriterV8) on the round-14 base.
const DIRECTION_V3_TAIL_OLD = ' Neither kind is preferred: the one that requires the smallest cognitive effort between the explanation and the understanding of the real concept wins.';
export function analogyWriterV9(): string {
  const base = writerV7Base();
  const dirStart = base.indexOf('What a good analogy is: ');
  const dirEnd = base.indexOf('\n', dirStart);
  const oldDir = base.slice(dirStart, dirEnd);
  const newDir = swap(oldDir, DIRECTION_V3_TAIL_OLD, ' Neither of these is preferred. It is never the concept itself at work: that is the other kind of scene.', 'analogy direction v9');
  return swapAll(base, [
    [oldDir, `What the reel's scene is: ${SCENE_DIRECTION}\n\nYou write the second kind: analogies. Another writer writes the first kind, and another step chooses between all of them.\n\n${newDir}`],
    ['return the 5 best, each a different idea.', 'return the 3 best, each a different idea.'],
    ['analogies, 5 of them,', 'analogies, 3 of them,'],
  ], 'analogy writer v9');
}

// The real-scene writer v2: round 9's writer with the tension line, the Lesson's idea, and no altitude.
const B = writerV7Base();
const between = (a: string, b: string) => { const i = B.indexOf(a); const j = B.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`scene writer v2: missing ${a.slice(0, 40)}`); return B.slice(i, j).trim(); };
const DETAIL = between('- HARD CONSTRAINT: a concrete detail stays only', '- The message may also');
const CONTEXT = between('- The message may also give', '- HARD CONSTRAINT: Plain, true words');
const PLAIN = between('- HARD CONSTRAINT: Plain, true words', '- Real companies, products, apps and services may be named');
const NAMES = between('- Real companies, products, apps and services may be named', 'How to work:');

export const SCENE_WRITER_V2 = `You write real scenes for the heart of a one-minute "AI 101" reel, a simple cartoon/paper animation that teaches one AI or software concept to ${AUDIENCE}. The narrator tells the scene right after a one-sentence definition of the concept.

What the reel's scene is: ${SCENE_DIRECTION}

You write the first kind: real scenes, the concept itself at work in a moment of this viewer's life. Another writer writes analogies, and another step chooses between all of them.

What the best real scenes have in common:
- Its name is the whole picture. Two to five words naming the moment, something a viewer can see in their head.
- HARD CONSTRAINT: it is one real moment from this viewer's own life, using technology as they do today: apps, websites and devices other people made, never software of their own that they build or run. When the concept works out of sight, behind something they use, the moment is still theirs and the scene shows the concept at work behind it. Its first words put the viewer in it, knowing what they are doing there and what for, before anything happens. The technology they would really use there is in the scene, named plainly. There is no cast to keep track of.
- HARD CONSTRAINT: the concept is really at work in the moment, the way it truly works there, as experts in the field know it. Nothing in the scene stands in for something else: every part is what it is.
- Then comes its turn: the one moment the concept does its job in the scene, showing the Lesson's idea at work as far as the moment can show it plainly. What the moment cannot show plainly is left for the reel's later beats, never squeezed in. ${TENSION} It is the concept doing what the Lesson says it does. The scene shows the idea at work and what it leads to there, never why the Lesson matters to the viewer: that is the reel's closing takeaway.
${DETAIL}
${CONTEXT}
${PLAIN}
${NAMES}

How to work: think of many moments, test each against every point above, and return the 3 best, each a different moment. When fewer than 3 meet every point above, return only those that do, even none: the reel then uses an analogy. Another step chooses between them, so do not rank them.

Return JSON matching the schema: scenes, up to 3 of them, each with name, explanation (two or three sentences, 30 to 38 words, spoken: the reel's voice says it nearly as written, so it holds no symbols and no labels in brackets), and turn (one sentence: the moment the concept does its job, and what the viewer sees happen). Nothing else.`;

// The real-scene check v2 (round 15): real_names now flags only what the names rule still bans; dated_fact flags a
// claim about a named company or product that can change.
export const SCENE_CHECK_V2 = `You check one real scene written for a one-minute reel that teaches one AI or software concept. The scene claims to show the concept itself at work in a moment of a viewer's life. You get the concept, the Lesson the reel teaches, and the scene. Judge as an expert in the field, strictly:
- concept_at_work: true only when the concept is really at work in this moment, not something else near it or a stand-in for it.
- true_as_shown: true only when everything the scene says happens is true of how the concept and the technology really work.
- real_names: true when it names a real person or a character from a film, show or book. Real companies, products, apps and services are allowed.
- dated_fact: true when it says something about a named company or product that can change: a version, a deal between companies, a price or a number.
Return JSON: concept_at_work, true_as_shown, real_names, dated_fact, and why (one sentence on the most serious problem, or "none"). Nothing else.`;
export const SCENE_CHECK_SCHEMA_V2 = {
  type: 'object',
  properties: { concept_at_work: { type: 'boolean' }, true_as_shown: { type: 'boolean' }, real_names: { type: 'boolean' }, dated_fact: { type: 'boolean' }, why: { type: 'string' } },
  required: ['concept_at_work', 'true_as_shown', 'real_names', 'dated_fact', 'why'],
  additionalProperties: false,
} as const;
