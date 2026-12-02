// Production copy of explainers/lab/drift-checks.ts, promoted verbatim 2026-12-02 (Lucas approved renders made this way); do not reword.
// Drift and known-ground checks (Lucas, 2026-12-01: "hallucination drift is our main enemy right now"; "Jev is cheap
// enough that it's absolutely worth it to add checks to make sure that everything is following the instructions
// properly. That can trigger a very cheap rewrite"; "I didn't want to SWAP the drift checks for the known ground checks.
// Both are important."). Lab only.
// - Drift (other_concept, unstated_fact): the concept itself drives the Lesson and the scene, and the scene says the facts
//   its turn depends on.
// - Known ground (unknown_ground): anything else a part needs is given in plain words where it is needed (prompts11
//   KNOWN_GROUND, the Lesson rule, director-v4 story-design.md).
// - The Lesson also keeps two_claims (its one-claim rule).
import { noul } from '@typesafe-ai/sdk';
import { defineQuestionSet } from '@/lib/reels/jev/question-set';

const UNKNOWN_GROUND_JUDGE =
  'The audience is people aged 15 to 45 getting better at AI, most of them not technical. Read text as a first-time viewer who knows what nearly everyone in this audience knows and has heard only what text itself says before each part. The concept named by term is the one new idea text sets out to teach. Answer yes when any part relies on something else this viewer may not know (another concept, how something works, what is true or expected) without giving it in plain words where it is needed.';
const unknownGround = (what: string) =>
  noul({ question: `Does any part of this ${what} rely on something a first-time viewer may not know, without giving it in plain words where it is needed?`, judge: UNKNOWN_GROUND_JUDGE });

export const LESSON_CHECK = defineQuestionSet({
  id: 'explainers-lab-lesson-check',
  version: 'explainers-lab-lesson-check-v4',
  questions: {
    two_claims: noul({
      question: 'Does this Lesson make more than one claim?',
      judge:
        'text is the one idea a reel teaches about the concept named by term. Answer yes when it states two or more separate ideas joined together, so a viewer would leave with more than one thing to remember. An idea with its reason, or with what it lets the viewer do or understand, is still one claim. A further effect, consequence or limit joined on to the idea is a second claim, unless it is itself the idea the Lesson teaches.',
    }),
    other_concept: noul({
      question: 'Does any part of this Lesson rest on the workings of a concept other than the one named by term?',
      judge:
        'text is the one idea a reel teaches about the concept named by term. Answer yes when part of it is explained by, or is really about, how a different concept works, so a viewer would need that other concept to understand it. Naming where the concept is used, or the everyday thing it shows up in, is fine.',
    }),
    unknown_ground: unknownGround('Lesson'),
  },
});

export const SCENE_CHECK = defineQuestionSet({
  id: 'explainers-lab-scene-check',
  version: 'explainers-lab-scene-check-v2',
  questions: {
    other_concept: noul({
      question: 'Does any moment of this scene need a concept other than the one named by term, one the reel does not teach?',
      judge:
        'text is the story a reel tells right after a one-line definition of the concept named by term; lesson says what the reel teaches. Answer yes when any moment only makes sense once the viewer knows how a different concept works, or when what happens in it is really caused by a different concept.',
    }),
    unstated_fact: noul({
      question: 'Does the scene leave out a fact the viewer needs to follow it?',
      judge:
        'Read text as a first-time viewer who has heard only the one-line definition of the concept named by term. Answer yes when any moment, above all the turn, depends on a fact the scene never says: what is true, what was expected, or why something counts as right or wrong.',
    }),
    unknown_ground: unknownGround('scene'),
  },
});

export const SCRIPT_CHECK = defineQuestionSet({
  id: 'explainers-lab-script-check',
  version: 'explainers-lab-script-check-v2',
  questions: {
    other_concept: noul({
      question: 'Does any line of this script teach something about a concept other than the one named by term, or beyond what lesson says?',
      judge:
        'text is the narration of a reel, line by line; lesson is the one idea it teaches about the concept named by term. Answer yes when any line explains how a different concept works, or adds a claim lesson does not make, so a viewer leaves with a second idea. Saying where the concept is used, or what lesson\'s idea means for the viewer, is fine.',
    }),
    unknown_ground: unknownGround('script'),
  },
});
/** The fields: term and text (the Lesson, the scene, or the script's lines in order); the scene check also reads lesson. */
export const CHECK_FIELDS = ['term', 'text', 'lesson'] as const;

export const DRIFT_MAX = 0.36; // Lucas, 2026-12-01: "Drop it to .36"
export const p = (answers: unknown, key: string): number => {
  const v = (answers as Record<string, { noul?: number }>)[key]?.noul;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Jev returned no ${key}`);
  return v;
};
