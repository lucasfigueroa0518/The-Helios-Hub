import { noul } from '@typesafe-ai/sdk';

import { defineQuestionSet } from '@/lib/reels/jev/question-set';

/**
 * Explainers analogy checks (3.9, EX3-124; replaces analogy scoring v6 and the own-material gate). Gates v2 and
 * comparison v2 (2026-11-25): truth as an expert knows it, with plain words read at their everyday meaning; the topic's
 * own term is never a real name; the comparison sees the Lesson, so "get it at once" includes it, as the writer's Lesson
 * rule does. Gates v3 (2026-11-27, EX4-192): truth judged against the Lesson, per row, plus a false cause and a missing step.
 * Questions, judge rules and state fields are the register's verbatim (planning/Explainer
 * Reels/DECISIONS.md, "Analogy checks v3"); tests/explainers-questions.test.ts fails if they drift.
 * Jev answers yes or no; code applies the thresholds and the pick (lib/explainers/ideas/analogy.ts),
 * never the model.
 *
 * Jev owns the golden set's leave-one-out (Lucas, 2026-10-25: "make sure Jev is responsible for the
 * leave-one-out strategy"): the golden match decides, by meaning, which golden examples teach the
 * topic's own concept, and those are left out of the writer's prompt. The gates and the comparison
 * never see the golden set.
 */

/** One call per golden example: does it teach the topic's concept? Hidden at GOLDEN_HIDE_AT or more. */
export const GOLDEN_MATCH = defineQuestionSet({
  id: 'explainers-golden-match',
  version: 'explainers-golden-match-v1',
  questions: {
    same_concept: noul({
      question: 'Does this example analogy teach the same concept as the topic?',
      judge:
        "Compare the concept the example was written for with the topic's title and learning objective. Answer yes when a viewer would learn essentially the same idea from both, even if the names differ; answer no when they are different concepts, even related ones.",
    }),
  },
});

export const GOLDEN_MATCH_FIELDS = ['topic_title', 'topic_scope', 'example_concept', 'example'] as const;

/**
 * Gates v3 (EX4-192, the truth gate): truth is judged against the Lesson. One call per mapping row asks whether that
 * row is false; code cuts a false row unless it is the first (the defining trait) or too few true rows would be left.
 * One call per candidate asks the whole-analogy questions: a false cause, a missing step, the real system, a real name.
 * A candidate fails a question at ANALOGY_GATE_MAX or more.
 */
export const ANALOGY_ROW_GATE = defineQuestionSet({
  id: 'explainers-analogy-row-gate',
  version: 'explainers-analogy-row-gate-v1',
  questions: {
    false_part: noul({
      question: 'Does this row of the analogy teach something false about the concept?',
      judge:
        "row is one row of the analogy's mapping: a part of the analogy and the part of the concept named by term that it stands for; analogy is the whole, for context, and lesson says what the reel teaches, in wording that may be loose. Judge the row against how the concept really works, as an expert in the field knows it, with its plain words read at their everyday meaning. Answer yes when the row's concept side is untrue of this concept (a statement true of something else, such as the way things worked before it, is still untrue here), or when the analogy's part, in the way the lesson uses it, behaves differently from the real part it stands for: it happens for another reason, in another order, or does something the real part never does. Answer no when the row is true of the concept as far as the lesson uses it; a way the everyday thing differs that the row does not use, including where the analogy says it stops matching, does not make the row false.",
    }),
  },
});

export const ANALOGY_ROW_GATE_FIELDS = ['term', 'lesson', 'analogy', 'row'] as const;

export const ANALOGY_GATES = defineQuestionSet({
  id: 'explainers-analogy-gates',
  version: 'explainers-analogy-gates-v3',
  questions: {
    false_cause: noul({
      question: 'Does this analogy show the lesson happening for a different reason than the real one?',
      judge:
        "Read the analogy's name, explanation and mapping against lesson, which says what the reel teaches in wording that may be loose, and against how the concept named by term really works, as an expert in the field knows it. Answer yes when what makes the result happen in the analogy is not what makes it happen in the concept, so a viewer would leave with the wrong reason. Answer no when the analogy's cause is the real cause, even in simpler words. Where the analogy says it stops matching never counts unless its explanation or a row leans on it.",
    }),
    missing_step: noul({
      question: 'Does this analogy leave out a step the lesson depends on?',
      judge:
        "Read the analogy's name, explanation and mapping against lesson, which says what the reel teaches in wording that may be loose, and against how the concept named by term really works, as an expert in the field knows it. Find each step lesson says must happen for its result, including how anything the result uses got there. Answer yes when any one of them has no part in the analogy's explanation or mapping, or is only implied, so a viewer would believe the result comes without it. Answer no when every one of them has a part in the analogy, even in simpler words; detail lesson does not name may be left out.",
    }),
    is_the_system: noul({
      question: 'Is this analogy the real system itself at work, rather than a comparison to something else?',
      judge:
        'Answer yes only when the scene is the actual technology doing its actual job: the real software, model, data or messages, shown working. Everyday things that resemble the concept\'s material (paper, a letter, a note, a conversation) are a comparison, so the answer is no.',
    }),
    real_names: noul({
      question: 'Does this analogy name a real brand, company, product, real person, or a character from a film, show or book?',
      judge:
        "Read the analogy's name, explanation and mapping. Answer yes when any of them names a real company, store, brand or product, a real person, or a character from a film, show or book. Answer no when everything it names is generic: kinds of things, places and jobs, open standards, and brand names that have become the everyday word for a kind of thing everyone knows. The topic's own term never counts.",
    }),
  },
});

export const ANALOGY_GATE_FIELDS = ['topic_title', 'topic_scope', 'term', 'lesson', 'analogy'] as const;

/** Asked twice per pair, with a and b swapped, so neither gains from going first. */
export const ANALOGY_COMPARE = defineQuestionSet({
  id: 'explainers-analogy-compare',
  version: 'explainers-analogy-compare-v2',
  questions: {
    a_over_b: noul({
      question: 'Would a viewer be more likely to remember this analogy and repeat it to a friend than the other one?',
      judge:
        "Analogy a and analogy b were both written to teach the concept in topic, and its lesson when topic gives one. Picture a viewer who meets one of them in a one-minute reel. Answer yes when that viewer would be more likely to get a at once (the concept, and its lesson when there is one), remember it a week later and repeat it to a friend than b; answer no when b is the one they would get, remember and repeat.",
    }),
  },
});

export const ANALOGY_COMPARE_FIELDS = ['topic', 'a', 'b'] as const;
