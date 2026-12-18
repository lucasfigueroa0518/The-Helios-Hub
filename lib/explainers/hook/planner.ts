/**
 * The definition hook's director (Explainers 5.0, iteration 5, Lucas 2026-12-17). One small model call
 * per reel, after the storyboard (frame 2's custom scene is designed) and the voice (word times
 * known), before frame 2 is built. It scores the scene: the few moments that carry the definition,
 * each on a word, on a part of the picture, with a technique chosen for what it makes the viewer
 * understand, and the one peak. The builder draws the picture with those moments (frame.md § The hook
 * score); code's energy layer (explainers/world-kit/hook.js) wraps it, on every moment, the same for
 * every reel; code (hook-plan.mjs) times the moments to their words and checks the hard rules.
 *
 * Iteration history: code drew the hook from generic moves on concept icons (every hook a flowchart),
 * then the builder alone drew it (the concept clear, the energy gone). Meaning and energy now each
 * have one owner, and this call only joins them.
 *
 * Prompt caching: the techniques and the rules are a stable system block (cached 1 h); only the
 * reel's facts are the per-request suffix (the user turn).
 */
import type Anthropic from '@anthropic-ai/sdk';

import { cachedSystemText } from '@/lib/anthropic-cache';
import { structuredJson } from '@/lib/explainers/ideas/generator';
import { TECHNIQUES, TECHNIQUE_IDS, MIN_MOMENTS, MAX_MOMENTS, MIN_GAP, CAMERA_GAP, OPEN_BY, MAX_STACK, scoreProblems, resolveScore } from '../../../explainers/world-kit/hook-plan.mjs';

export const HOOK_PLANNER_VERSION = 'hook-director-v5';

export type HookWord = { text: string; start: number; end: number };
export type HookFacts = {
  term: string;
  /** The definition, as the voice says it (frame 2's voiceover). */
  line: string;
  words: HookWord[];
  /** Frame 2's storyboard block: its scene and its shots, each tied to words. */
  frameBrief: string;
  /** The frame's length (s). */
  dur: number;
};
export type RawHookScore = {
  idea: string;
  moments: { word: number; techniques: string[]; on: string; shows: string; peak: boolean }[];
  why: string;
};

const techniqueLines = TECHNIQUE_IDS.map((k) => {
  const t = TECHNIQUES[k as keyof typeof TECHNIQUES];
  return `- ${k} (${t.by}): ${t.what}. For: ${t.for}.`;
}).join('\n');

export const HOOK_PLANNER_SYSTEM = `You direct the first five seconds of a short vertical explainer reel about an AI concept, for people aged 15–45 getting better at using AI.

The reel opens on its definition: a voice says one plain sentence of what the term is, the captions show those words at the top of the screen, and below them a picture makes the same sentence visible. That picture is already designed (you get its scene and its shots, each tied to words) and a builder will draw it from the reel's own world. It is the viewer's first picture of the concept, and it is the hook: it has to stop someone scrolling and make the definition click, together with the words.

The frame has two layers. The picture carries the meaning. Around it, code adds the hook's energy on every reel: a camera that lands and drifts in 3D, a transition that drives every camera moment, light, rings and particles where each moment happens, a sound on every moment and on the words between, and on the peak a colour pop, a flash, a shake, speed lines, sparkles, a low hit and a chime. The same layer runs on every later frame of the reel. Your score tells that layer when and where: each moment you pick is seen and heard, so a few well-chosen moments make the five seconds feel full, and moments picked only for energy turn it into noise.

THE TECHNIQUES (shots: the builder's shots change what is in frame; camera: code's hook camera; picture: the builder draws it)
${techniqueLines}

HOW TO SCORE
1. Start from the meaning. Read the sentence and the scene, and decide what the viewer must see happen, in order, for the definition to be understood. Each of those is a candidate moment, on the word that says it.
2. Pick each moment's technique for what it makes the viewer understand: the technique whose "for" matches what the definition says happens at that word. Two moments may use the same technique when the meaning repeats (the same thing happening again is information); never pick one for variety.
3. Shape the five seconds: something happens in the first instant, so the picture is already moving when the viewer decides (a question they want answered); then the explanation plays clearly, with no cut, push or whip while a process is being shown so it can be read; then the peak, the moment the definition's payoff becomes visible; then a short settle. The peak is usually the result or the change the definition promises.
4. The picture is the storyboard's. Your moments happen to the objects already in its scene. cut_in and pull_back go where its shots cut closer or widen; push and whip are the hook camera's own and need no shot. Never add an object, a word on screen, or a different idea.

HARD RULES (code checks them)
1. ${MIN_MOMENTS}–${MAX_MOMENTS} moments, in time order, each on a word of the line (its index in the word list), or −1 for the frame's first instant.
2. The first moment lands within ${OPEN_BY} s.
3. Moments are at least ${MIN_GAP} s apart; camera moments (cut_in, pull_back, push, whip) at least ${CAMERA_GAP} s apart, and one moment has at most one of them.
4. At most ${MAX_STACK} techniques on one moment; the peak may have ${MAX_STACK + 1}.
5. Exactly one moment has peak true, never the opening moment. breath and shake are the peak's only; give it breath when the moment before it leaves room, and shake only when the payoff is a physical hit or collision.
6. Every moment names the part of the picture it happens to (on) and what it makes the viewer understand (shows), in plain words.
7. why: two sentences on how the score makes this definition land.`;

const SCORE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['idea', 'moments', 'why'],
  properties: {
    idea: { type: 'string' },
    moments: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['word', 'techniques', 'on', 'shows', 'peak'],
        properties: {
          word: { type: 'integer' },
          techniques: { type: 'array', items: { type: 'string', enum: TECHNIQUE_IDS } },
          on: { type: 'string' },
          shows: { type: 'string' },
          peak: { type: 'boolean' },
        },
      },
    },
    why: { type: 'string' },
  },
} as const;

export function hookPlannerParams(facts: HookFacts, model: string, fix: string[] = [], previous?: RawHookScore) {
  const words = facts.words.map((w, i) => `${i}: ${w.text} (${w.start.toFixed(2)}s)`).join('\n');
  const messages: Anthropic.MessageParam[] = [{
    role: 'user',
    content: `Term: ${facts.term}\nDefinition (the voice): "${facts.line}"\nThe frame lasts ${facts.dur.toFixed(2)} s.\n\nWords:\n${words}\n\nThe picture (frame 2's storyboard block):\n${facts.frameBrief}\n\nWrite the score. idea: one sentence, what the picture makes visible by the end.`,
  }];
  if (fix.length && previous) {
    messages.push({ role: 'assistant', content: JSON.stringify(previous) });
    messages.push({ role: 'user', content: `Code found these problems with the score; fix them and keep the rest:\n${fix.map((f) => `- ${f}`).join('\n')}` });
  }
  return {
    model,
    max_tokens: 2000,
    system: cachedSystemText(HOOK_PLANNER_SYSTEM),
    output_config: { format: { type: 'json_schema', schema: SCORE_SCHEMA } },
    messages,
  };
}

/** The score from a director reply (its structured JSON). */
export function scoreFromMessage(message: Pick<Anthropic.Message, 'content' | 'stop_reason'>): RawHookScore {
  return structuredJson(message, 'hook director') as RawHookScore;
}

/**
 * Live: one call, and one more when code finds a hard-rule problem. Tests pass a stub client;
 * nothing reaches the API without the lazy import.
 */
export async function planHook(facts: HookFacts, model: string, opts: { client?: Pick<Anthropic, 'messages'> } = {}): Promise<{ score: RawHookScore; messages: Anthropic.Message[]; problems: string[] }> {
  const client = opts.client ?? (await import('@/lib/anthropic')).anthropic;
  const ask = async (fix: string[] = [], previous?: RawHookScore) => (await client.messages.create(hookPlannerParams(facts, model, fix, previous) as never)) as Anthropic.Message;
  const first = await ask();
  let score = scoreFromMessage(first);
  const messages = [first];
  let problems = resolveScore(score, { words: facts.words, dur: facts.dur }).problems;
  if (problems.length) {
    const again = await ask(problems, score);
    messages.push(again);
    score = scoreFromMessage(again);
    problems = resolveScore(score, { words: facts.words, dur: facts.dur }).problems;
  }
  return { score, messages, problems };
}

export { scoreProblems };
