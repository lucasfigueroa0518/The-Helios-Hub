import { noul } from '@typesafe-ai/sdk';

import { defineQuestionSet } from '@/lib/reels/jev/question-set';

/**
 * Explainers analogy checks (3.9, EX3-124; replaces analogy scoring v6 and the own-material gate). Gates v2 and
 * comparison v2 (2026-11-25): truth as an expert knows it, with plain words read at their everyday meaning; the topic's
 * own term is never a real name; the comparison sees the Lesson, so "get it at once" includes it, as the writer's Lesson
 * rule does. Gates v3 (2026-11-27, EX4-192): truth judged against the Lesson, per row, plus a false cause and a missing step.
 * Gates v4 and comparison v3 (2026-11-28, Teaching 2.0): the missing step goes (the analogy shows one cause and leaves
 * other steps out; a false cause still fails it), and the comparison picks the one a newcomer hearing it once would
 * understand the lesson from more clearly, not the one they would repeat. Gates v5 and comparison v4 (2026-11-28, Lucas's
 * critiques of the last 8 reels): four strength checks (the opening, loose detail, no layer taken away, a word heard another
 * way); one turn is the comparison's job, not a gate (Lucas, 2026-11-28: "pick only"), and it names all of these reasons.
 * Questions, judge rules and state fields are the register's verbatim (planning/Explainer
 * Reels/DECISIONS.md, "Analogy checks v4"); tests/explainers-questions.test.ts fails if they drift.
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
 * Gates v4 (EX4-192, the truth gate; Teaching 2.0): truth is judged against the Lesson. One call per mapping row asks
 * whether that row is false; code cuts a false row unless it is the first (the turn) or too few true rows would be left.
 * One call per candidate asks the whole-analogy questions: a false cause, the real system, a real name.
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
  version: 'explainers-analogy-gates-v8',
  questions: {
    false_cause: noul({
      question: 'Does this analogy show the lesson happening for a different reason than the real one?',
      judge:
        "Read the analogy's name, explanation and mapping against lesson, which says what the reel teaches in wording that may be loose, and against how the concept named by term really works, as an expert in the field knows it. Answer yes when what makes the result happen in the analogy is not what makes it happen in the concept, so a viewer would leave with the wrong reason. Answer no when the analogy's cause is the real cause, even in simpler words. Where the analogy says it stops matching never counts unless its explanation or a row leans on it.",
    }),
    is_the_system: noul({
      question: 'Is this analogy the real system itself at work, rather than a comparison to something else?',
      judge:
        'Answer yes only when the scene is the actual technology doing its actual job: the real software, model, data or messages, shown working. Everyday things that resemble the concept\'s material (paper, a letter, a note, a conversation) are a comparison, so the answer is no. So is the concept\'s own everyday form outside technology, people or things in daily life doing the same job: the writer is asked to reach for it first, so the answer is no.',
    }),
    real_names: noul({
      question: 'Does this analogy name a real brand, company, product, real person, or a character from a film, show or book?',
      judge:
        "Read the analogy's name, explanation and mapping. Answer yes when any of them names a real company, store, brand or product, a real person, or a character from a film, show or book. Answer no when everything it names is generic: kinds of things, places and jobs, open standards, and brand names that have become the everyday word for a kind of thing everyone knows. The topic's own term never counts.",
    }),
    lost_opening: noul({
      question: "Would a newcomer hearing the first words of this analogy not yet know what situation or thing they are in and what it is for?",
      judge:
        "Read the explanation's first sentence as a viewer who hears it once, at speaking pace, with only the concept's name before it. Answer yes when those words start on an action, an instruction or a list before they say what situation or thing this is and what it is for, so the viewer must wait or guess to find out where they are. Answer no when the first words put the viewer in a situation or thing they recognise and make clear what it is for. A thing whose workings everyone knows, named plainly, counts, and so does a stake the viewer would feel without being told.",
    }),
    loose_detail: noul({
      question: "Does this analogy hold a detail a newcomer would wonder about that it never explains or uses?",
      judge:
        "Read the explanation as a viewer who hears it once. Answer yes when a concrete detail (an object, an action, a name or an odd choice) does not carry the point, so that viewer would stop to ask why it is there and never get an answer. Answer no when every concrete detail is either ordinary for the situation or carries the point.",
    }),
    no_layer: noul({
      question: "Is the everyday side of this analogy no easier for a newcomer to picture than the concept itself?",
      judge:
        "Answer yes when the situation is as abstract or as unfamiliar to a newcomer as the concept, so mapping one onto the other adds a step to follow instead of taking one away. Answer yes too when most newcomers know the situation only by its name, or when its turn rests on how something in it works inside, out of sight, in a way most newcomers could not describe. Knowing what a thing is for is enough when the turn shows only that. Answer no when a newcomer already understands the situation and its turn better than the concept, including when it is the concept's own everyday form outside technology.",
    }),
    misread_word: noul({
      question: "Does this analogy rely on a word most people would first take in a different sense than the one meant?",
      judge:
        "Read every word in the sense most viewers would take first, hearing it once. Answer yes when the analogy works only if a word or phrase is taken in a less common sense, or when it can be heard two ways and the more common one is wrong here. Answer no when every word means what most viewers would take it to mean.",
    }),
  },
});

export const ANALOGY_GATE_FIELDS = ['topic_title', 'topic_scope', 'term', 'lesson', 'analogy'] as const;

/** Asked twice per pair, with a and b swapped, so neither gains from going first. */
export const ANALOGY_COMPARE = defineQuestionSet({
  id: 'explainers-analogy-compare',
  version: 'explainers-analogy-compare-v4',
  questions: {
    a_over_b: noul({
      question: 'Would a newcomer hearing this analogy once understand the lesson more clearly from it than from the other one?',
      judge:
        "Analogy a and analogy b were both written to teach the concept in topic, and its lesson when topic gives one. Picture a viewer new to the concept who hears one of them once, at speaking pace, in a one-minute reel, with no chance to replay it. Answer yes when that viewer would understand the lesson (the concept, when topic gives no lesson) more clearly from a than from b: from its first words they know where they are and what it is for; it has one moment to follow, rather than a chain of events or a setup they have to be told how it works (each costs attention as an event does); every detail carries the point; the everyday side is clearer to them than the concept; every word means what most people take it to mean; and it leaves them with the real reason. Answer no when b is the one they would understand more clearly.",
    }),
  },
});

export const ANALOGY_COMPARE_FIELDS = ['topic', 'a', 'b'] as const;
