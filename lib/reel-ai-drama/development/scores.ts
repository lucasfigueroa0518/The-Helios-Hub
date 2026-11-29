import { noul, score } from '@typesafe-ai/sdk';

import { isGroupName } from '@/lib/reel-ai-drama/checks/variety';
import type { DramaJevRunner } from '@/lib/reel-ai-drama/jev';
import { defineQuestionSet } from '@/lib/reels/jev/question-set';
import { knownToViewer } from '@/lib/reel-ai-drama/writing/validate';
import { ERAS, pitchBrief, pitchCentral, STORY_TYPES, type Pitch, type Score } from '@/lib/reel-ai-drama/types';

/**
 * The two Jev scores (PROCESS.md D4, D5), kept separate (research 05 §11: a blended score lets a
 * thrilling story with no photos pass). Code combines the answers into 0–1 with fixed weights; Jev
 * never sees a weight or a bar. Bump a set's version on any wording change.
 *
 * Prompt-pollution rule (CALIBRATION.md): no question names a calibration story or a real AI event.
 */

const LEVELS = 4; // score rubrics are indexed 0..4

// ── Drama (MD-29 weighted most; MD-24's three criteria; a turn and stakes) ───

const NOT_THE_TELLING =
  'Judge the events the pitch describes, not how it is written. A large number, a clever ending, or a small act with a big consequence earns nothing here on its own.';

// v10 (protagonist, 2026-11-27): `central_want` asks for one protagonist the viewer follows and the turn lands on; someone else
// may drive the turn, and the scorer never checks for the protagonist's own choice (that is the producer's job). `opposition`
// accepts a group that acts (a board, a government, a crowd of users). Question ids are unchanged so earlier answers line up.
// v9 (iteration 12): `players` joins as a gate; the cast says which names the viewer already knows.
// v8 (iteration 11): the central figure is a named person the viewer follows, never a company or a group, and someone who only
// receives events doesn't count; a want at level 3 or above is now a gate. The other questions are v7's, which restored v5 (MD-114, MD-116).
export const DRAMA_SET = defineQuestionSet({
  id: 'reel-ai-drama-drama-v10',
  version: '10',
  questions: {
    central_want: score(
      {
        question: 'Is the story told through one named person, the protagonist, who wants something, whom the viewer follows from start to end, and on whom the turn lands?',
        judge: `The protagonist is one named person the viewer follows from the first moment to the last and sees the events through. They want something (a wish, an ambition, a fear, a conviction; a quiet want counts as fully as a fight), the story question is about them, and the turn lands on them: it changes their situation. Someone else may drive the turn; what matters is that it reaches them. Viewers connect with people, so a company, a lab, a product, a market, a ranking, a group or a crowd is never the protagonist, however it acts. A story that moves between several people with no one followed throughout has no protagonist, even when the pitch names one. ${NOT_THE_TELLING}`,
      },
      [
        'No person at the center. The story is about a company, a product, a figure, a ranking, a market move or an announcement.',
        'People are named, but no one is followed: the story moves between them, or the real subject is an organization or a group.',
        'A person is at the center, but their want is vague, or the turn does not reach them.',
        'One named person with a clear want, followed through the story, and the turn lands on them.',
        'One named person with a specific want, followed from the first moment to the last, and the turn changes their situation decisively.',
      ],
    ),
    stakes: score(
      {
        question: 'How much did the people in this story stand to win or lose, in a situation that mattered?',
        judge: `Reward situations where a person's career, company, reputation, principles, survival or a relationship was really on the line, and where the outcome was genuinely uncertain at the time. Penalize stakes that are only money changing hands, only asserted, or carried by no one in particular. ${NOT_THE_TELLING}`,
      },
      [
        'Nothing real was at stake for anyone in particular.',
        'Small or routine stakes; the outcome was never in doubt.',
        'Real stakes for someone, though contained.',
        'High stakes for named people, with an uncertain outcome.',
        'Everything was on the line for named people: a company, a career, a life\'s work or a conviction, with the outcome in real doubt.',
      ],
    ),
    scene: score(
      {
        question: 'Does the story hold one vivid, concrete detail or moment that makes it a scene a viewer can see?',
        judge: `A scene is a specific place, object, message, room or exchange at a specific moment: something a viewer could picture. Generic settings (a meeting, a statement, a launch, an interview) are not scenes unless something particular happened in them. ${NOT_THE_TELLING}`,
      },
      [
        'No scene: the story is a summary of outcomes.',
        'A generic setting with nothing particular in it.',
        'A specific setting, but nothing memorable happens in it.',
        'A concrete moment or detail a viewer can picture.',
        'An unforgettable concrete moment or object that carries the story by itself.',
      ],
    ),
    turn: score(
      {
        question: 'Does the story turn: a reversal, a surprise or a decision that changes what the story is about?',
        judge: `A turn is something that happens inside the events and changes their direction or meaning (a betrayal, a refusal, a reversal of fortune, a hidden fact coming out). A neat closing line is not a turn. ${NOT_THE_TELLING}`,
      },
      [
        'No turn: events run in a straight line.',
        'A minor development that changes little.',
        'A real development, but expected.',
        'A clear reversal or surprise that changes the direction of the story.',
        'A reversal that changes what the whole story was about.',
      ],
    ),
    implication: score(
      {
        question: 'Does what happened have a real implication for the AI world: how it was built, who leads it, or where it is going?',
        judge: `Reward stories whose outcome shaped the companies, people, technology or rules of the AI world, or still does. Penalize stories that matter only to the people in them, or whose implication is claimed rather than shown. ${NOT_THE_TELLING}`,
      },
      [
        'None: it changed nothing beyond itself.',
        'A small or short-lived effect.',
        'A real but local effect on one company or person.',
        'A clear effect on how the AI world was built or who leads it.',
        'A defining effect: the AI world would look different without it.',
      ],
    ),
    // MD-82: the pitch gate. A plot needs someone pushing back for a reason, and one bounded episode.
    opposition: score(
      {
        question: 'Does someone with agency push back against the protagonist, for a motive the record shows?',
        judge: `Opposition is a named person, or a group that acts (a board, a government, a crowd of users who cancel and demand), that chooses to resist, compete with, block or turn on the protagonist, wanting something of their own, and whose reason for it is on the record (said, written or reported), not guessed. Churn, a market, a deadline, physics, "the industry" or bad luck is a circumstance, not an opposition. Critics who only comment do not count. ${NOT_THE_TELLING}`,
      },
      [
        'No opposition: nothing pushes back, or only circumstances do.',
        'Resistance from a faceless force, or critics who only comment.',
        'A named opponent or a group that acts pushes back, but the motive is missing or only guessed.',
        'A named opponent or a group that acts chooses to push back, for a motive the record shows.',
        'An opponent with a want of their own and a recorded motive, whose choices collide with the protagonist\'s and shape the outcome.',
      ],
    ),
    bounded_episode: score(
      {
        question: 'Is this one bounded episode: a single story question decided within days to a few months?',
        judge: `A bounded episode opens on a definite moment and closes when one question is decided (yes or no), all inside days, weeks or a few months. Penalize a saga that spans years, a career summary, a run of separate events strung together, or a question that is still open. Background from earlier years is fine when the deciding stretch itself is short. ${NOT_THE_TELLING}`,
      },
      [
        'No episode: a long saga, a profile or a string of separate events, with no single question decided.',
        'A question exists, but it plays out over years or is never decided.',
        'One question, decided over many months to about a year, or the deciding stretch is hard to pin down.',
        'One question, decided within a few months.',
        'One question, decided within days or weeks, with a clear opening moment and a clear end.',
      ],
    ),
    // Iteration 12: a known name is nearly free, a new one costs attention, and a minute can only repay so many.
    players: score(
      {
        question: 'Can this story be told with one person to follow, one opposing force, and about two names the viewer has to learn?',
        judge: `Count the names the telling can't do without: people, companies and products that can't be reduced to a plain role. A cast entry with known: true costs the viewer nothing and is not counted. Reward a story where the viewer holds the same two sides from start to finish, and where something in it is already known to them. Penalize a relay, where each new stranger hands the story to the next and most appear once, so learning a name never pays off. ${NOT_THE_TELLING}`,
      },
      [
        'A crowd of strangers: many names to learn, and no one to follow.',
        'A relay: the story passes from stranger to stranger, each needing an introduction.',
        'One person to follow, but about four names to learn, or nothing the viewer already knows.',
        'One person to follow and one opposing force, with about three names to learn.',
        'One person to follow and one opposing force, with about two names to learn or fewer, and a name the viewer already knows.',
      ],
    ),
    mostly_spectacle: noul({
      question: 'Is this pitch mainly about a figure, a valuation, a ranking, a market move, or a corporate announcement, rather than about people\'s choices and what came of them?',
      judge: 'Answer yes when the heart of the pitch is a number or an announcement and the people in it are incidental. Answer no when a person\'s choices are the heart of it, even if a number or an announcement is part of it.',
    }),
    about_ai: noul({
      question: 'Is this story part of how the AI world was built: building AI, the people and companies racing in it, a fight over it, or the origins of a person, lab or company that went on to shape it?',
      judge: 'Answer yes when AI, or the making of someone or something that later shaped AI (a lab, a chipmaker, a founder), is at the heart of what happens. Answer no when the story is about some other business of the people involved (retail, cloud contracts, labor, politics, rockets, cars) with no line to AI, even if the people are famous in AI.',
    }),
    announced_plan: noul({
      question: 'Is this mainly the announcement of something planned or promised (a project, an investment, a product to come), rather than events that actually happened and turned?',
      judge: 'Answer yes when the story is a plan, pledge or launch event and what it leads to has not happened yet. Answer no when the events played out and something changed because of them, even if they began with an announcement.',
    }),
  },
});

/** v5 (MD-82): opposition and a bounded episode join; the central want still weighs most (MD-29). Restored in v7 (MD-114). */
export const DRAMA_WEIGHTS = { central_want: 0.3, opposition: 0.15, bounded_episode: 0.1, stakes: 0.1, scene: 0.1, turn: 0.15, implication: 0.1 } as const;

/**
 * The gate on the protagonist: under this level (one person with a clear want, followed, whom the turn reaches) there is no one for the viewer to
 * follow, so the score is capped under any sensible bar, whatever the rest of the story earns (MD-29, iteration 11: a skip).
 */
export const CENTRAL_WANT_GATE = 3;
export const NO_CENTRAL_WANT_CAP = 0.45;
/** MD-82: no opposition with agency and a recorded motive (index below 2) caps the score the same way. */
export const NO_OPPOSITION_CAP = 0.45;
/** MD-82: no bounded episode (index below 2: a saga, or a question never decided) caps the score the same way. */
export const NO_EPISODE_CAP = 0.45;
/** More names than a minute can repay (index below 2: a relay or a crowd) caps the score the same way. */
export const PLAYERS_GATE = 2;
export const TOO_MANY_PLAYERS_CAP = 0.45;
/** "Mostly spectacle" (noul at or above SPECTACLE_YES) caps the score the same way. */
export const SPECTACLE_YES = 0.5;
export const SPECTACLE_CAP = 0.5;
/** "Mainly an announced plan" (Lucas skipped the announcement of a plan) caps the score the same way. */
export const ANNOUNCED_YES = 0.5;
/** Without an AI-world player at the center (MD-11, MD-29: why Lucas skipped the pin) the score is capped. */
export const NO_PLAYER_CAP = 0.45;
/** Not an AI story (a famous AI figure's other business) caps the score under the bar. */
export const ABOUT_AI_NO = 0.5;
export const NOT_AI_CAP = 0.45;

type ScoreAnswers = Record<string, { score?: number; noul?: number } | undefined>;

function level(answers: ScoreAnswers, key: string): number {
  const v = answers[key]?.score;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Jev returned no ${key} score`);
  return Math.min(LEVELS, Math.max(0, v));
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export function combineDrama(answers: ScoreAnswers): Score {
  const notes: Record<string, string> = {};
  let total = 0;
  for (const [key, w] of Object.entries(DRAMA_WEIGHTS)) {
    const v = level(answers, key);
    total += w * (v / LEVELS);
    notes[key] = `${v.toFixed(2)}/4`;
  }
  const want = level(answers, 'central_want');
  if (want < CENTRAL_WANT_GATE && total > NO_CENTRAL_WANT_CAP) {
    total = NO_CENTRAL_WANT_CAP;
    notes.cap = 'no protagonist the viewer follows and the turn lands on (MD-29)';
  }
  if (level(answers, 'opposition') < 2 && total > NO_OPPOSITION_CAP) {
    total = NO_OPPOSITION_CAP;
    notes.cap = notes.cap ?? 'no opposition with agency and a motive in the record (MD-82)';
  }
  if (level(answers, 'bounded_episode') < 2 && total > NO_EPISODE_CAP) {
    total = NO_EPISODE_CAP;
    notes.cap = notes.cap ?? 'not one bounded episode (MD-82)';
  }
  const players = answers.players?.score;
  if (typeof players === 'number') {
    notes.players = `${players.toFixed(2)}/4`;
    if (players < PLAYERS_GATE && total > TOO_MANY_PLAYERS_CAP) {
      total = TOO_MANY_PLAYERS_CAP;
      notes.cap = notes.cap ?? 'more players than the viewer can hold (a relay or a crowd of strangers)';
    }
  }
  const spectacle = answers.mostly_spectacle?.noul;
  if (typeof spectacle === 'number') {
    notes.mostly_spectacle = spectacle.toFixed(2);
    if (spectacle >= SPECTACLE_YES && total > SPECTACLE_CAP) {
      total = SPECTACLE_CAP;
      notes.cap = notes.cap ?? 'mainly a number or an announcement, not people acting on a want';
    }
  }
  const aboutAi = answers.about_ai?.noul;
  if (typeof aboutAi === 'number') {
    notes.about_ai = aboutAi.toFixed(2);
    if (aboutAi < ABOUT_AI_NO && total > NOT_AI_CAP) {
      total = NOT_AI_CAP;
      notes.cap = notes.cap ?? 'not an AI story';
    }
  }
  const announced = answers.announced_plan?.noul;
  if (typeof announced === 'number') {
    notes.announced_plan = announced.toFixed(2);
    if (announced >= ANNOUNCED_YES && total > SPECTACLE_CAP) {
      total = SPECTACLE_CAP;
      notes.cap = notes.cap ?? 'mainly an announced plan, not events that happened';
    }
  }
  return { score: round(total), notes };
}

// ── Material (MD-22): how likely real visuals exist, from the idea alone ─────

export const MATERIAL_SET = defineQuestionSet({
  id: 'reel-ai-drama-material-v1',
  version: '1',
  questions: {
    famous_faces: score(
      {
        question: 'How heavily photographed are the central people of this story?',
        judge: 'Judge how likely many usable, real photographs of the central people exist: public figures who appear often at events, on stages and in the press score high; private or rarely seen people score low.',
      },
      [
        'No one in it is likely to have any public photo.',
        'A photo or two may exist of someone in it.',
        'The central people have some public photos.',
        'The central people are widely photographed.',
        'The central people are among the most photographed figures in their field, over many years.',
      ],
    ),
    named_place: score(
      {
        question: 'Does the story happen in a real, nameable place that could be photographed or shown on a map?',
        judge: 'A specific building, room, venue, city or site scores high. "Online", "at the company" or no place at all scores low.',
      },
      [
        'No place.',
        'Only a vague place (a city, "the office").',
        'A named organization\'s offices or a known city.',
        'A specific, named place.',
        'A specific, named and well-photographed place tied to the moment.',
      ],
    ),
    published_artifacts: score(
      {
        question: 'How likely is it that published artifacts of this story exist and can be shown: posts, statements, documents, filings, papers, web pages, headlines?',
        judge: 'Reward stories that left a public paper trail with dates. Penalize stories known only through retellings or anonymous accounts.',
      },
      [
        'None likely.',
        'Perhaps a passing mention in the press.',
        'Some press coverage or an official statement.',
        'Several published artifacts: posts, statements, documents or a paper.',
        'A rich paper trail: dated documents, posts, filings or papers that show the key moments themselves.',
      ],
    ),
    photographed_events: score(
      {
        question: 'Were the key moments, or the public events around them, photographed or filmed?',
        judge: 'Hearings, trials, stages, keynotes, ceremonies, launches and press events are usually photographed. Private meetings, calls and messages are not, unless images surfaced later.',
      },
      [
        'Nothing in the story was photographed.',
        'Only unrelated or generic images exist.',
        'Some public events around the story were photographed.',
        'The main public moments were photographed or filmed.',
        'The key moments themselves were widely photographed or filmed.',
      ],
    ),
    variety: score(
      {
        question: 'How many different kinds of real visual could plausibly tell this story (people, places, documents, posts, products, logos, maps, charts, archival)?',
        judge: 'Count kinds, not quantity: a story told only through portraits scores low even if many exist.',
      },
      ['One kind at most.', 'Two kinds.', 'Three kinds.', 'Four or five kinds.', 'Six or more kinds.'],
    ),
    era_photos: score(
      {
        question: 'Do photos from the right time exist: the people as they looked then, the places and things as they were then?',
        judge: 'Recent stories about public figures score high. Stories from before the people were public, or from before photos were common online, score lower unless archival images are known to exist.',
      },
      [
        'Nothing from the time is likely to exist.',
        'Little from the time; mostly later photos.',
        'Some images from the time.',
        'Good images from the time.',
        'Abundant images from the time.',
      ],
    ),
  },
});

export const MATERIAL_WEIGHTS = {
  famous_faces: 0.25,
  photographed_events: 0.2,
  published_artifacts: 0.2,
  variety: 0.15,
  named_place: 0.1,
  era_photos: 0.1,
} as const;

export function combineMaterial(answers: ScoreAnswers): Score {
  const notes: Record<string, string> = {};
  let total = 0;
  for (const [key, w] of Object.entries(MATERIAL_WEIGHTS)) {
    const v = level(answers, key);
    total += w * (v / LEVELS);
    notes[key] = `${v.toFixed(2)}/4`;
  }
  return { score: round(total), notes };
}

// ── State and calls ─────────────────────────────────────────────────────────

/**
 * Drama is judged from the pitch alone: no expected visuals, no sources. Iteration 5 (MD-100): the story is
 * the prose brief (`pitchBrief` reads an older pitch's text); the central figure is `pitchCentral`.
 */
export function dramaState(p: Pitch) {
  return {
    title: p.title,
    brief: pitchBrief(p),
    story_type: STORY_TYPES[p.story_type],
    era: ERAS[p.era],
    event_date: p.event_date,
    cast: p.cast.map((c) => ({ name: c.name, role: c.role, known: knownToViewer(c) })),
    central_figure: pitchCentral(p),
    why_now: p.why_now,
  };
}

/** Material is judged from the idea, not the producer's own list of visuals (no self-grading). */
export function materialState(p: Pitch) {
  return {
    title: p.title,
    brief: pitchBrief(p),
    era: ERAS[p.era],
    event_date: p.event_date,
    cast: p.cast.map((c) => ({ name: c.name, role: c.role, kind: c.kind })),
  };
}

export type Scorable = { id: string | null; pitch: Pitch };

export async function scoreDrama(jev: DramaJevRunner, row: Scorable): Promise<Score> {
  const result = await jev.ask({ component: 'drama_score', state: dramaState(row.pitch), set: DRAMA_SET, questions: DRAMA_SET.questions, pitchId: row.id });
  const drama = combineDrama(result.answers as unknown as ScoreAnswers);
  return capWithoutPerson(capWithoutPlayer(drama, row.pitch), row.pitch);
}

/** A company, product or group can't be the central figure: the same gate in code, on what the pitch says its center is. */
export function capWithoutPerson(drama: Score, pitch: Pitch): Score {
  const central = pitchCentral(pitch).toLowerCase();
  const entry = pitch.cast.find((c) => c.name.trim().toLowerCase() === central);
  const person = pitch.cast.some((c) => c.kind === 'person') && (!entry || (entry.kind === 'person' && !isGroupName(entry.name)));
  if (person || drama.score <= NO_CENTRAL_WANT_CAP) return drama;
  return { score: NO_CENTRAL_WANT_CAP, notes: { ...drama.notes, cap: drama.notes.cap ?? 'the central figure is not a named person (MD-29)' } };
}

/** The story must center on someone from the central blue-chip list (MD-11): a cast member with a player_id. */
export function capWithoutPlayer(drama: Score, pitch: Pitch): Score {
  if (pitch.cast.some((c) => c.player_id) || drama.score <= NO_PLAYER_CAP) return drama;
  return { score: NO_PLAYER_CAP, notes: { ...drama.notes, cap: drama.notes.cap ?? 'no AI-world player at the center (MD-11)' } };
}

export async function scoreMaterial(jev: DramaJevRunner, row: Scorable): Promise<Score> {
  const result = await jev.ask({ component: 'material_score', state: materialState(row.pitch), set: MATERIAL_SET, questions: MATERIAL_SET.questions, pitchId: row.id });
  return combineMaterial(result.answers as unknown as ScoreAnswers);
}
