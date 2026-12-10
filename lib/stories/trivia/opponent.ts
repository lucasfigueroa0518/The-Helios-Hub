/**
 * The opponent (AT-74, AT-75): a small, cheap model answers each "Are you smarter than AI?" question once,
 * from what it already knows (no web search, no tools to look anything up), and must pick an option. The
 * slide names it before the reveal and shows what it picked, right or wrong, after.
 *
 * The opponent is GPT-5 nano until OpenAI stops serving it (Lucas, 2026-11-30); then Llama 3.1 8B takes over
 * (his 2026-11-16 test: Haiku 4.5 got 10 of 10 right, GPT-5 nano 7, Llama 3.1 8B 6). Llama is an open model, so it
 * outlives any one host: fal serves it, and Hugging Face's router behind it.
 *
 * Any failed call moves on to the next in OPPONENTS within the same question, so the switch misses no answer: a
 * deactivation can come back as a 401 or 403 as well as a 404. Only a failure that says the model is gone counts
 * toward retiring it (a host with no key here is skipped, never counted). A model reported gone on
 * RETIRE_AFTER_DAYS separate days with no answer in between is retired (stories.settings `trivia_opponent`): it
 * is no longer asked and the next one becomes the opponent. Should every model be retired, all are tried again.
 * The label always names the model that actually answered; the day's pick reads the stored answers, so a
 * weaker or stronger opponent changes nothing else.
 *
 * Every key already exists (FAL_API_KEY, HF_TOKEN, OPENAI_API_KEY). None is a Claude call, so there is no
 * cache_control to set; the shared system text still comes first in every request.
 */
import { nyDate, recordCost } from '@/lib/stories/repository';
import type { StoriesDb } from '@/lib/stories/db';

import { LETTERS, type Letter, type TriviaOption } from './types';

type Via = 'openai' | 'fal' | 'hf';
/** One opponent: a model at one host (`id`), what the slide calls it, and its price (USD per million tokens). */
type OpponentModel = { id: string; model: string; label: string; via: Via; price: { input: number; output: number } };

/** In order: the opponent, then who takes over when it is gone. The same model at two hosts keeps one label. */
export const OPPONENTS: readonly OpponentModel[] = [
  { id: 'gpt-5-nano@openai', model: 'gpt-5-nano', label: 'GPT-5 nano', via: 'openai', price: { input: 0.05, output: 0.4 } },
  // fal's any-llm returns no token counts: the row is an estimate (characters / 4) at a deliberately high rate.
  { id: 'llama-3.1-8b@fal', model: 'meta-llama/llama-3.1-8b-instruct', label: 'Llama 3.1 8B', via: 'fal', price: { input: 0.2, output: 0.2 } },
  // Hugging Face's router (OpenAI-style chat) picks a provider that serves the model; the rate is a high estimate.
  { id: 'llama-3.1-8b@hf', model: 'meta-llama/Llama-3.1-8B-Instruct', label: 'Llama 3.1 8B', via: 'hf', price: { input: 0.2, output: 0.2 } },
];

/** A model reported gone on this many separate days, with no answer in between, is retired. */
export const RETIRE_AFTER_DAYS = 3;
/** stories.settings key for the retirement state. */
export const OPPONENT_STATE_KEY = 'trivia_opponent';
/** `gone`: the days each model was reported gone since its last answer; `retired`: when and why. */
export type OpponentState = { gone: Record<string, string[]>; retired: Record<string, { on: string; detail: string }> };
/** Shown under the opponent's name before the reveal. */
export const OPPONENT_TAG = '(no web search)';

/** What the slide shows: who answered and what it picked. */
/** `ms`: how long the model took to answer (wall clock, recorded from 2026-12-07; older answers have none). */
export type Opponent = { model: string; label: string; picked: Letter; ms?: number };

const RULES = [
  'You are a contestant in a multiple-choice trivia game.',
  'Answer from what you already know. You cannot look anything up.',
  'You must choose exactly one of the options, your best guess, even when you are unsure. Not answering is not allowed.',
];
const TOOL_NAME = 'answer';

/** A failed opponent request: the HTTP status and the body as text. */
export class OpponentHttpError extends Error {
  constructor(readonly status: number, readonly body: string) {
    super(`${status} ${body.slice(0, 300)}`);
  }
}

/** No key for a host here: not the model's fault, so the next model is asked and nothing is counted. */
export class OpponentNoKeyError extends Error {}

/** The endpoints the opponent can be asked through; each returns the parsed JSON or throws OpponentHttpError. */
export type OpponentClient = {
  openai: (body: Record<string, unknown>) => Promise<unknown>;
  fal: (body: Record<string, unknown>) => Promise<unknown>;
  hf?: (body: Record<string, unknown>) => Promise<unknown>;
};

/** The live client (OpenAI chat completions; fal's any-llm), keys from the environment. */
export function liveOpponentClient(env: NodeJS.ProcessEnv = process.env): OpponentClient {
  const post = async (url: string, auth: string | null, body: Record<string, unknown>) => {
    if (!auth) throw new OpponentNoKeyError(`no key for ${url}`);
    const res = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(60_000), headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new OpponentHttpError(res.status, text);
    return JSON.parse(text) as unknown;
  };
  return {
    openai: (body) => post('https://api.openai.com/v1/chat/completions', env.OPENAI_API_KEY ? `Bearer ${env.OPENAI_API_KEY}` : null, body),
    fal: (body) => post('https://fal.run/fal-ai/any-llm', env.FAL_API_KEY ? `Key ${env.FAL_API_KEY}` : null, body),
    hf: (body) => post('https://router.huggingface.co/v1/chat/completions', env.HF_TOKEN ? `Bearer ${env.HF_TOKEN}` : null, body),
  };
}

/** The model is gone (retired, unknown, or nobody serves it), as opposed to busy, broken or refusing. */
export function modelGone(e: unknown): boolean {
  if (!(e instanceof OpponentHttpError)) return false;
  if (e.status === 404) return true;
  // OpenAI: a retired or unknown model is a 400 that says so (not a bad parameter on a live model).
  if (e.status === 400) return /model_not_found|model_not_supported|not supported by any provider|has been deprecated|does not exist|no longer available/i.test(e.body);
  // fal: the model dropped from its list (a 422 on the model field), or no provider serves it.
  if (e.status === 422) return /"loc":\s*\[\s*"body"\s*,\s*"model"\s*\]|0 endpoints/i.test(e.body);
  // Hugging Face: no provider serves the model any more.
  if (e.status === 410) return true;
  return false;
}

type Asked = { picked: string | null; inputTokens: number; outputTokens: number };

async function viaOpenai(client: OpponentClient, m: OpponentModel, user: string, letters: string[]): Promise<Asked> {
  type Chat = { choices?: Array<{ message?: { refusal?: string | null; tool_calls?: Array<{ function?: { arguments?: string } }> } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  const res = (await client.openai({
    model: m.model,
    messages: [{ role: 'system', content: [...RULES, 'Give your choice by calling the answer tool.'].join('\n') }, { role: 'user', content: user }],
    tools: [{ type: 'function', function: { name: TOOL_NAME, description: 'Your one answer: the letter of the option you choose.', strict: true, parameters: { type: 'object', properties: { choice: { type: 'string', enum: letters } }, required: ['choice'], additionalProperties: false } } }],
    tool_choice: { type: 'function', function: { name: TOOL_NAME } },
    reasoning_effort: 'minimal',
    max_completion_tokens: 2000,
  })) as Chat;
  const msg = res.choices?.[0]?.message;
  let picked: string | null = null;
  if (!msg?.refusal) {
    try {
      picked = (JSON.parse(msg?.tool_calls?.[0]?.function?.arguments ?? '{}') as { choice?: unknown }).choice as string ?? null;
    } catch {
      picked = null;
    }
  }
  return { picked, inputTokens: res.usage?.prompt_tokens ?? 0, outputTokens: res.usage?.completion_tokens ?? 0 };
}

async function viaFal(client: OpponentClient, m: OpponentModel, user: string, letters: string[]): Promise<Asked> {
  const system = [...RULES, 'Reply with only the letter of your choice.'].join('\n');
  const res = (await client.fal({ model: m.model, system_prompt: system, prompt: user })) as { output?: unknown; error?: unknown };
  const out = typeof res.output === 'string' && !res.error ? res.output.trim() : '';
  // the first standalone option letter in the reply
  const hit = out.match(/\b([A-Z])\b/g)?.find((l) => letters.includes(l)) ?? null;
  return { picked: hit, inputTokens: Math.ceil((system.length + user.length) / 4), outputTokens: Math.ceil(out.length / 4) };
}

async function viaHf(client: OpponentClient, m: OpponentModel, user: string, letters: string[]): Promise<Asked> {
  if (!client.hf) throw new OpponentNoKeyError('no Hugging Face client');
  type Chat = { choices?: Array<{ message?: { content?: string | null } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  const res = (await client.hf({
    model: m.model,
    messages: [{ role: 'system', content: [...RULES, 'Reply with only the letter of your choice.'].join('\n') }, { role: 'user', content: user }],
    max_tokens: 10,
  })) as Chat;
  const out = (res.choices?.[0]?.message?.content ?? '').trim();
  const hit = out.match(/\b([A-Z])\b/g)?.find((l) => letters.includes(l)) ?? null;
  return { picked: hit, inputTokens: res.usage?.prompt_tokens ?? 0, outputTokens: res.usage?.completion_tokens ?? 0 };
}

const EMPTY_STATE: OpponentState = { gone: {}, retired: {} };

export async function readOpponentState(db: StoriesDb): Promise<OpponentState> {
  try {
    const { rows } = await db.query<{ value: OpponentState }>(`SELECT value FROM stories.settings WHERE key = $1`, [OPPONENT_STATE_KEY]);
    const v = rows[0]?.value;
    return { gone: v?.gone ?? {}, retired: v?.retired ?? {} };
  } catch {
    return { ...EMPTY_STATE };
  }
}

async function saveOpponentState(db: StoriesDb, state: OpponentState): Promise<void> {
  await db.query(
    `INSERT INTO stories.settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, 'worker', now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [OPPONENT_STATE_KEY, JSON.stringify(state)],
  );
}

/** The opponents still asked, in order (all of them when every one is retired, so a game never loses its AI). */
export function liveOpponents(state: OpponentState): readonly OpponentModel[] {
  const live = OPPONENTS.filter((m) => !state.retired[m.id]);
  return live.length ? live : OPPONENTS;
}

type AskInput = {
  client: OpponentClient;
  db: StoriesDb;
  setId: string | null;
  question: string;
  options: TriviaOption[];
  log?: (line: string) => void;
  now?: Date;
};

/** Ask the opponent once. Null when it could not answer (the question then has no opponent). */
export async function askOpponent(a: AskInput): Promise<Opponent | null> {
  const log = a.log ?? ((line: string) => console.log(line));
  const user = [a.question, '', ...a.options.map((o) => `${o.letter}. ${o.text}`)].join('\n');
  const letters: string[] = a.options.map((o) => o.letter);
  const today = nyDate(a.now ?? new Date());
  const state = await readOpponentState(a.db);
  let changed = false;
  const save = async () => {
    if (!changed) return;
    try {
      await saveOpponentState(a.db, state);
    } catch (e) {
      log(`trivia-opponent: state not saved (${(e as Error).message})`);
    }
  };
  let gone: string | null = null;
  for (const m of liveOpponents(state)) {
    let r: Asked;
    const started = Date.now();
    try {
      r = m.via === 'openai' ? await viaOpenai(a.client, m, user, letters) : m.via === 'hf' ? await viaHf(a.client, m, user, letters) : await viaFal(a.client, m, user, letters);
    } catch (e) {
      if (e instanceof OpponentNoKeyError) {
        log(`trivia-opponent: ${m.id} skipped (${e.message}); trying the next model`);
        continue;
      }
      if (modelGone(e)) {
        gone = m.id;
        const days = state.gone[m.id] ?? [];
        if (!days.includes(today)) {
          state.gone[m.id] = [...days, today];
          changed = true;
        }
        if ((state.gone[m.id] ?? []).length >= RETIRE_AFTER_DAYS && !state.retired[m.id]) {
          state.retired[m.id] = { on: today, detail: `gone on ${state.gone[m.id]!.join(', ')}: ${(e as Error).message.slice(0, 160)}` };
          changed = true;
          log(`trivia-opponent: ALERT ${m.id} retired after ${RETIRE_AFTER_DAYS} days unavailable; the next model is now the opponent`);
        }
        log(`trivia-opponent: ${m.id} unavailable (${(e as Error).message.slice(0, 160)}); trying the next model`);
        continue;
      }
      // Busy, broken, refused access: not counted against it, but the next model answers this question.
      gone = m.id;
      log(`trivia-opponent: ${m.id} failed (${(e as Error).message.slice(0, 160)}); trying the next model`);
      continue;
    }
    // It answered: whatever was counted against it starts over.
    if (state.gone[m.id]) {
      delete state.gone[m.id];
      changed = true;
    }
    await save();
    try {
      const usd = (r.inputTokens * m.price.input + r.outputTokens * m.price.output) / 1e6;
      await recordCost(a.db, { setId: a.setId, vendor: m.via, component: 'trivia-opponent', model: m.model, inputTokens: r.inputTokens, outputTokens: r.outputTokens, usd });
    } catch (e) {
      log(`trivia-opponent: cost not recorded (${(e as Error).message})`);
    }
    if (!r.picked || !LETTERS.includes(r.picked as Letter) || !letters.includes(r.picked)) {
      log(`trivia-opponent: ${m.id} gave no valid choice, no opponent answer`);
      return null;
    }
    if (gone) log(`trivia-opponent: ${gone} unavailable, answered with ${m.id}`);
    return { model: m.model, label: m.label, picked: r.picked as Letter, ms: Date.now() - started };
  }
  await save();
  log('trivia-opponent: no opponent model is served, no opponent answer');
  return null;
}
