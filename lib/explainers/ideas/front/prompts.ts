// Production copy of explainers/lab/prompts.ts, promoted verbatim 2026-12-02 (Lucas approved renders made this way); do not reword.
// Analogy lab prompts (side build, 2026-11-29). Not wired into the pipeline: the lab decides which, if any, ships.
// Lucas: "It should be reaching for the easiest analogies that are highly apt for the core lesson and map well to the
// actual concept. NOT trying to map to the words given by the input." The writer writes 5 and stops choosing; "the
// chooser needs to have a high level view on things"; gates are a truth filter only.
import { ANALOGY_SCHEMA, ANALOGY_WORDS, ANALOGY_WRITER_INSTRUCTIONS, PLAIN_WORDS_RULE } from '@/lib/explainers/ideas/generator';

/** Theme brief v6's audience. */
export const AUDIENCE = 'non-technical though technically curious Americans aged 15 to 45 who want to get better at AI';

/** What a good analogy is (Lucas approved 2026-11-29, last line removed). One owner: every lab prompt points here. */
export const GOOD_ANALOGY =
  'The best analogy is the one a newcomer gets fastest and leaves with the right picture of how the concept works. It is something they already understand, chosen for the concept\'s nature (what it fundamentally is and does), whose own reason for working is the lesson\'s reason, so understanding it is understanding the concept.';

/** The round 2 chooser's preference (one owner: the R2 chooser and writer W2 both point here). */
export const PREFER_LIVED =
  'Prefer the comparison this viewer has lived themselves, something they have done, felt or handled, over one they know only from watching others, from a role they have never held, or from a device whose workings they never see. Prefer a plain everyday moment over a staged situation. A comparison taken from the same world as the concept explains nothing new, however close it looks.';

export const CANDIDATES = 5;

/** Writer A: today's writer (v20) with only the agreed changes: five candidates, no picking, no "most direct", audience v6. */
export function writerASystem(howTo?: string, ret?: string): string {
  let s = ANALOGY_WRITER_INSTRUCTIONS;
  const swap = (a: string, b: string) => {
    if (s.split(a).length !== 2) throw new Error(`writer A: "${a.slice(0, 60)}" not found once`);
    s = s.replace(a, b);
  };
  swap('You write the analogy at the heart of', 'You write analogies for the heart of');
  swap(
    'to business owners and curious professionals. Your goal is the analogy a newcomer hearing it once would understand at once: the most direct comparison, never the most inventive one.',
    `to ${AUDIENCE}.\n\nWhat a good analogy is: ${GOOD_ANALOGY}`,
  );
  swap("It is the most direct everyday comparison, clearer to the viewer than the concept's technology:", "It is clearer to the viewer than the concept's technology:");
  swap('- HARD CONSTRAINT: when the message lists rejected analogies with why each failed, write a new analogy free of those faults.\n', '');
  swap(
    'How to work: think of many candidates, test each against every point above, and keep the most direct one, the one a newcomer hearing it once would understand best; a clever or far-fetched comparison never beats a plain, close one.',
    howTo ?? `How to work: think of many candidates, test each against every point above, and return the ${CANDIDATES} best, each a different idea. Another step chooses between them, so do not rank them.`,
  );
  if (ret !== '') swap('Return JSON matching the schema: name, explanation', ret ?? `Return JSON matching the schema: analogies, ${CANDIDATES} of them, each with name, explanation`);
  if (/most direct/.test(s)) throw new Error('writer A still says "most direct"');
  return s;
}

/** Round 3 (Lucas, 2026-11-30): call 1 writes the single best analogy it can; call 2 starts from it and writes 4
 * that each beat the one before. W1's call 2 sees the writer guidance only; W2's also sees the chooser's preference. */
export const WRITER_FIRST = () =>
  writerASystem('How to work: think of many candidates, test each against every point above, and return the one best analogy.', '');
const ESCALATE_HOW = `How to work: the message gives a starting analogy for this concept. Write 4 new analogies, each a different idea and each better than the one before it, the first better than the starting analogy. Better means better by every point above: a newcomer gets it faster and leaves with a truer picture of how the concept works. Better never means more detailed, more clever or more elaborate; when a plainer comparison does the job better, it is the better one.`;
const ESCALATE_RET = 'Return JSON matching the schema: analogies, 4 of them in order, each with name, explanation';
export const WRITER_ESCALATE_1 = () => writerASystem(ESCALATE_HOW, ESCALATE_RET);
export const WRITER_ESCALATE_2 = () => writerASystem(`${ESCALATE_HOW}\n\nThe step that chooses the reel's analogy also judges this way: ${PREFER_LIVED}`, ESCALATE_RET);

/** Writer B: nature first. */
export const WRITER_B = `You write analogies for the heart of a one-minute "AI 101" reel, a simple cartoon/paper animation that teaches one AI or software concept to ${AUDIENCE}. The narrator says the analogy right after a one-sentence definition of the concept.

What a good analogy is: ${GOOD_ANALOGY}

How to work:
1. First say the concept's nature in one or two plain sentences: what it fundamentally is and does, and why, the way an expert would explain it to a friend. This is about the concept itself, not the wording of the lesson you are given.
2. Then look for things the viewer already understands that share that nature: the same thing happens there for the same reason the Lesson gives. The concept's own everyday form, outside technology, is welcome. Prefer what needs the least explaining.
3. Return the ${CANDIDATES} best, each a different idea. Another step chooses between them, so do not rank them.

What each analogy must be:
- HARD CONSTRAINT: true where it maps and honest where it breaks, judged against the Lesson. Every part it shows behaves like the real part it stands for, as experts in the field know it. Every everyday thing stops matching its concept somewhere; the analogy never leans on that place, and you name it in breaks.
- HARD CONSTRAINT: ${PLAIN_WORDS_RULE} This holds for the name, the explanation and every detail in it.
- It names no real company, store or product, no real person, and no character from a film, show or book. A brand name that has become the everyday word for a kind of thing is fine, and so is the concept's own name.

Return JSON matching the schema: nature, then analogies, ${CANDIDATES} of them, each with name (two to five words naming the everyday thing or situation, something a viewer can see in their head), explanation (two or three sentences, ${ANALOGY_WORDS[0]} to ${ANALOGY_WORDS[1]} words, spoken: the reel's voice says it nearly as written, so it holds no symbols and no labels in brackets), mapping (two to four rows, the most important first, and only parts the explanation itself shows: each row pairs one with the part of the concept it stands for, true as experts know the concept), and breaks (one sentence: where the everyday thing stops matching the concept). Nothing else.`;

const ANALOGY_ITEM = ANALOGY_SCHEMA;
export const WRITER_A_SCHEMA = {
  type: 'object',
  properties: { analogies: { type: 'array', items: ANALOGY_ITEM } },
  required: ['analogies'],
  additionalProperties: false,
} as const;
export const WRITER_B_SCHEMA = {
  type: 'object',
  properties: {
    nature: { type: 'string', description: "One or two plain sentences: what the concept fundamentally is and does, and why." },
    analogies: { type: 'array', items: ANALOGY_ITEM },
  },
  required: ['nature', 'analogies'],
  additionalProperties: false,
} as const;

const CHOOSER_BASE = `You choose the analogy for a one-minute "AI 101" reel, a simple cartoon/paper animation that teaches one AI or software concept to ${AUDIENCE}. The narrator says the analogy once, right after a one-sentence definition of the concept, and the rest of the reel is built on it.

What a good analogy is: ${GOOD_ANALOGY}

You get the concept, the Lesson the reel teaches, and several candidate analogies, each with what its parts stand for and where it stops matching. Every candidate has already been checked for truth. Read them all as this viewer would hear them, once, then judge them against each other as a whole: which one would make this viewer understand the concept fastest and most truly?`;

const RANK_RETURN = `Return JSON: ranking (every candidate's letter, best first) and why (one or two sentences on why your first choice beats your second). Nothing else.`;

/** Chooser 1: the statement alone, judged as a whole. */
export const CHOOSER_1 = `${CHOOSER_BASE}\n\n${RANK_RETURN}`;

/** Chooser 2: the same, plus the ways this session saw analogies fail, as principles. */
export const CHOOSER_2 = `${CHOOSER_BASE}

An analogy can sound good and still fail this viewer. It fails when:
- it matches the words used to describe the concept rather than the concept itself, so its parts line up but the reason they work does not carry over;
- it needs explaining itself: it rests on how something works that most newcomers could not describe, or know only by name;
- it invents a detail or a situation to make the parts fit, something that does not happen that way in real life;
- it acts the concept out instead of explaining it: the scene is the mechanism performed by people or things, so the viewer learns nothing they had not already heard;
- it only works if the viewer already knows that the concept works like it;
- it leaves a false belief: something true in the scene that the viewer would wrongly carry over to the concept.

${RANK_RETURN}`;

export const RANK_SCHEMA = {
  type: 'object',
  properties: {
    ranking: { type: 'array', items: { type: 'string' } },
    why: { type: 'string' },
  },
  required: ['ranking', 'why'],
  additionalProperties: false,
} as const;

/** Chooser 3, step 1: a newcomer hears one analogy and says what they now think the concept is. */
export const READER = `You are a newcomer: one of ${AUDIENCE}. You have never heard of the concept named below. A narrator explains it to you with one comparison. Say in two or three plain sentences what you now think the concept is and does, and why it works that way. Say only what the comparison gave you; where it left you unsure or confused, say so. Return JSON: understanding. Nothing else.`;

export const READER_SCHEMA = {
  type: 'object',
  properties: { understanding: { type: 'string' } },
  required: ['understanding'],
  additionalProperties: false,
} as const;

/** Chooser 3, step 2: rank the readers by how truly they now understand the concept. */
export const GRADER = `You judge how well newcomers understood a concept after one comparison. Each reader is one of ${AUDIENCE}, heard a different comparison for the concept, and then said what they now think it is and does. You get the concept, the Lesson (what the reel teaches), and what each reader said.

Rank the readers by how truly they now understand the concept: what it fundamentally is and does, and the Lesson's reason. A reader who now believes something false ranks below one who is only vague. Judge only what they understood, not how well they put it.

${RANK_RETURN.replace("every candidate's letter", "every reader's letter")}`;

/** Round 2 (2026-11-29): false_cause no longer removes candidates, so the chooser judges that truth itself. */
const CHOOSER_BASE_R2 = CHOOSER_BASE.replace(
  'Every candidate has already been checked for truth.',
  "Candidates have been checked for plain errors of fact, but not for whether their reason for working is the concept's reason; judge that yourself.",
);
if (CHOOSER_BASE_R2 === CHOOSER_BASE) throw new Error('round 2 chooser swap missed');
export const CHOOSER_R1 = `${CHOOSER_BASE_R2}\n\n${RANK_RETURN}`;

/** Round 2 variant: prefer what the viewer has lived over what they have only watched or been told about. */
export const CHOOSER_R2 = `${CHOOSER_BASE_R2}

${PREFER_LIVED}

${RANK_RETURN}`;

/** Round 4 (Lucas approved v2, 2026-11-30): "ALLOW the use of something real when it helps the explanation". Writer A
 * loses "clearer to the viewer than the concept's technology" and gains one sentence; everything else stays. */
export function writerAllowRealSystem(): string {
  const base = writerASystem();
  const a = "It is clearer to the viewer than the concept's technology: when the concept itself has an everyday form outside technology, that form, shown doing its job, is the analogy to reach for first.";
  if (base.split(a).length !== 2) throw new Error('round 4 writer swap missed');
  return base.replace(a, 'When the concept itself has an everyday form outside technology, that form, shown doing its job, is the analogy to reach for first. It may show or touch the real technology when that makes the explanation clearer.');
}
const SAME_WORLD = ' A comparison taken from the same world as the concept explains nothing new, however close it looks.';
if (!PREFER_LIVED.includes(SAME_WORLD)) throw new Error('round 4 chooser line missing');
/** Round 4 chooser: R2 without the same-world line. */
export const CHOOSER_R4 = CHOOSER_R2.replace(SAME_WORLD, '');

// Round 5 (Lucas, 2026-11-30): phones and apps count as known worlds; the chooser asks for the fastest grasp of the
// true cause (not the most parts mapped) and no longer marks down a device the viewer never sees inside.
function swap(base: string, from: string, to: string, label: string): string {
  if (base.split(from).length !== 2) throw new Error(`round 5 swap missed: ${label}`);
  return base.replace(from, to);
}
export function writerR5System(): string {
  return swap(writerAllowRealSystem(),
    'It is built on something everyone already knows how it works, from daily life, home, food and cooking, shopping and money, travel, school, work or popular culture, even if they have never done it themselves.',
    'It is built on something everyone already knows how it works, the phones and apps they use every day included, even if they have never done it themselves.',
    'writer worlds');
}
export const CHOOSER_R5 = swap(
  swap(CHOOSER_R4,
    'which one would make this viewer understand the concept fastest and most truly?',
    "which one would this viewer grasp fastest while leaving with the concept's true cause? Mapping more parts does not make a candidate better.",
    'chooser question'),
  ', from a role they have never held, or from a device whose workings they never see.',
  ' or from a role they have never held.',
  'chooser device');

// Round 6 (Lucas, 2026-11-30): direction v2 is the one owner; every lab prompt is aligned to it (plan: alignment list
// W1-W6, G, C1-C2). Everyday things and real tech are equal kinds; the least-effort one wins.
export const DIRECTION_V2 =
  "The best analogy is the one a newcomer gets fastest and leaves with the right picture of how the concept works. It is something they already understand, chosen for the concept's nature (what it fundamentally is and does), whose own reason for working is the lesson's reason, so understanding it is understanding the concept. It can be an everyday thing or moment, or real technology they already use, told in everyday terms. Neither kind is preferred: the one that requires the smallest cognitive effort between the explanation and the understanding of the real concept wins.";
function swapAll(base: string, pairs: [string, string][], label: string): string {
  let s = base;
  for (const [a, b] of pairs) s = swap(s, a, b, `${label}: ${a.slice(0, 50)}`);
  return s;
}
export function writerV6System(): string {
  const s = swapAll(writerASystem(), [
    [GOOD_ANALOGY, DIRECTION_V2],
    ["It is clearer to the viewer than the concept's technology: when the concept itself has an everyday form outside technology, that form, shown doing its job, is the analogy to reach for first. ", ''],
    ['It is built on something everyone already knows how it works, from daily life, home, food and cooking, shopping and money, travel, school, work or popular culture, even if they have never done it themselves.',
      'It is built on something everyone already knows how it works, even if they have never done it themselves: the natural world, their own body and senses, the people and groups around them, or the world people have made, its places, objects, routines, services and the technology they use.'],
    ['Two to five words naming the everyday situation or thing', 'Two to five words naming the situation or thing'],
    ['seeing why it happens in the everyday situation is seeing why', 'seeing why it happens in the situation is seeing why'],
    ['Every everyday thing stops matching its concept somewhere', 'Every analogy stops matching its concept somewhere'],
  ], 'writer v6');
  return s.split('where the everyday thing stops matching the concept').join('where the analogy stops matching the concept');
}
export const WRITER_V6_SCHEMA = JSON.parse(
  JSON.stringify(WRITER_A_SCHEMA).split('everyday role or situation').join('situation or thing').split('everyday thing or situation').join('situation or thing').split('where the everyday thing stops matching').join('where the analogy stops matching'),
);
export const CHOOSER_V6 = swapAll(CHOOSER_R5, [
  [GOOD_ANALOGY, DIRECTION_V2],
  ["which one would this viewer grasp fastest while leaving with the concept's true cause?", 'which one wins by the measure above?'],
  ['Prefer the comparison this viewer has lived themselves', 'Prefer the analogy this viewer has lived themselves'],
  ['Prefer a plain everyday moment over a staged situation.', 'Prefer a plain moment over a staged situation.'],
], 'chooser v6');

// Round 7 (Lucas, 2026-12-01): direction v3 = v2 with real tech narrowed to tech they know how it works ("using a phone
// keyboard isn't understanding how it guesses"); the picker gets one line defining effort (know how it works, picture
// it, no idea of its own the concept lacks).
export const DIRECTION_V3 = swap(DIRECTION_V2, 'or real technology they already use, told in everyday terms.', 'or real technology they already use and know how it works, told in everyday terms.', 'direction v3');
export function writerV7System(): string {
  return swap(writerV6System(), DIRECTION_V2, DIRECTION_V3, 'writer v7');
}
export const CHOOSER_V7 = swapAll(CHOOSER_V6, [
  [DIRECTION_V2, DIRECTION_V3],
  ['which one wins by the measure above?', 'which one wins by the measure above? Effort is everything the viewer must do to get from the analogy to the concept: know how the analogy itself works (using a thing is not knowing how it works), picture it, and carry any idea of its own that the concept does not have.'],
], 'chooser v7');
