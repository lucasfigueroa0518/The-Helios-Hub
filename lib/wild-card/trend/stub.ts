/**
 * Offline stand-ins for one run of the Trend & Strategy node (`scripts/wild_card_trend.ts --stub`):
 * fake posts with real local images and videos, and canned Jev, Haiku and interpret answers. Nothing
 * here reaches a network; it exists so the whole runner can be exercised end to end for free.
 */
import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import type Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';

import type { JevRawResult, TrendJevAsk } from './judge/jev';
import type { TopComment } from './judge/post';
import { judgeQuestions, type JudgeQuestion } from './judge/questions';
import type { MessagesCreate } from './llm';
import type { BaselineEntry } from './score';
import type { Format, Post } from './types';
import { hashtagLane } from './watchlist';

const run = promisify(execFile);

/** Deterministic 0–1 numbers from a seed string, so a stub run is the same every time. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  let a = (h ^ (h >>> 16)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COLOURS = ['#1f2933', '#ff5e1a', '#138510', '#2b6cb0', '#9b2c2c', '#d69e2e', '#553c9a', '#2c7a7b'];

async function stubImage(file: string, colour: string, label: string): Promise<string> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="675"><rect width="100%" height="100%" fill="${colour}"/><text x="40" y="340" font-size="44" font-family="Helvetica" fill="#fff">${label}</text></svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
  return file;
}

async function stubVideo(file: string, seconds: number): Promise<string> {
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc=duration=${seconds}:size=320x568:rate=10`, '-pix_fmt', 'yuv420p', file]);
  return file;
}

export interface StubCollect {
  candidates: Post[];
  baselines: Record<string, BaselineEntry[]>;
}

/**
 * ~70 fake posts over five lanes, with baselines, real PNG slides and two real test videos (8 s and
 * 25 s). Mixes in the cases the rules must catch: under 24 h, over 30 days, paid, hidden likes,
 * reels over 10 s, a reel with no file, and reels whose length must be read from the file.
 */
export async function stubCollect(runDir: string, now: Date): Promise<StubCollect> {
  const src = path.join(runDir, 'stub-src');
  await mkdir(src, { recursive: true });
  const shortReel = await stubVideo(path.join(src, 'reel-8s.mp4'), 8);
  const longReel = await stubVideo(path.join(src, 'reel-25s.mp4'), 25);
  const rand = seededRandom('stub-collect');
  const lanes = [
    { lane: 'stub_page_a', username: 'stub_page_a', source: 'watchlist' as const, followers: 120_000 },
    { lane: 'stub_page_b', username: 'stub_page_b', source: 'watchlist' as const, followers: 48_000 },
    { lane: 'stub_page_c', username: 'stub_page_c', source: 'watchlist' as const, followers: 900_000 },
    { lane: hashtagLane('aitools'), username: '', source: 'sc-hashtag' as const, followers: null },
    { lane: 'trending', username: '', source: 'sc-trending' as const, followers: null },
  ];
  const candidates: Post[] = [];
  const baselines: Record<string, BaselineEntry[]> = {};
  let n = 0;
  for (const l of lanes) {
    const base: BaselineEntry[] = [];
    for (let i = 0; i < 14; i++) {
      n++;
      const id = `ig:STUB${String(n).padStart(3, '0')}`;
      const roll = rand();
      const format: Format = roll < 0.4 ? 'photo' : roll < 0.7 ? 'carousel' : 'reel';
      const followers = l.followers ?? Math.round(5_000 + rand() * 400_000);
      const likes = Math.round(followers * (0.002 + rand() * rand() * 0.06));
      const comments = Math.round(likes * (0.01 + rand() * 0.05));
      const ageDays = i === 0 ? 0.4 : i === 1 ? 41 : 1.2 + rand() * 18;
      const username = l.username || `stub_creator_${n}`;
      const slides = format === 'carousel' ? 3 : 1;
      const media: Post['media'] = [];
      if (format === 'reel') {
        const which = i % 4;
        // 0: length known, short · 1: known, too long · 2: length read from the file · 3: no file at all
        media.push(
          which === 3
            ? { kind: 'video', url: null, durationS: null }
            : { kind: 'video', url: null, file: which === 1 ? longReel : shortReel, durationS: which === 0 ? 8 : which === 1 ? 25 : null },
        );
      } else {
        for (let s = 0; s < slides; s++) {
          const file = await stubImage(path.join(src, `${n}-${s}.png`), COLOURS[(n + s) % COLOURS.length], `${username} · ${s + 1}/${slides}`);
          media.push({ kind: 'image', url: null, file });
        }
      }
      const post: Post = {
        id,
        shortcode: `STUB${n}`,
        permalink: `https://www.instagram.com/p/STUB${n}/`,
        username,
        source: l.source,
        lane: l.lane,
        format,
        takenAt: new Date(now.getTime() - ageDays * 86_400_000).toISOString(),
        caption: `Stub caption ${n}: a ${format} about using AI at work. #ai`,
        likes: i === 5 ? null : likes,
        comments,
        views: format === 'reel' ? likes * 12 : null,
        followers,
        durationS: format === 'reel' ? (media[0].durationS ?? null) : null,
        isPaid: i === 7,
        isCollab: false,
        audio: format === 'reel' ? 'original' : null,
        accountKind: 'creator',
        media,
        thumbnailUrl: null,
      };
      candidates.push(post);
      base.push({ id, likes: post.likes, comments, followers });
    }
    for (let h = 0; h < 10; h++) {
      const f = l.followers ?? 100_000;
      const likes = Math.round(f * (0.004 + rand() * 0.01));
      base.push({ id: `${l.lane}:old${h}`, likes, comments: Math.round(likes * 0.02), followers: f });
    }
    baselines[l.lane] = base;
  }
  return { candidates, baselines };
}

export function stubComments(postId: string): TopComment[] {
  const rand = seededRandom(`comments:${postId}`);
  return [
    { text: 'this is literally me every monday', likes: Math.round(rand() * 400) },
    { text: 'saving this for my team', likes: Math.round(rand() * 120) },
    { text: 'which tool is this?', likes: Math.round(rand() * 60) },
  ];
}

/** A plausible answer for one question: gates mostly clear, a few posts trip one. */
function stubAnswer(q: JudgeQuestion, rand: () => number, tripGate: boolean): number | string {
  if (q.kind === 'score') return 1 + Math.floor(rand() * 10);
  if (q.kind === 'choice') return q.options![Math.floor(rand() * q.options!.length)];
  if (q.group === 'gate') return tripGate && rand() < 0.3 ? 0.85 : Math.round(rand() * 0.2 * 100) / 100;
  return Math.round((0.2 + rand() * 0.75) * 100) / 100;
}

/** Canned Jev for one post (scores come back 0-indexed, as Jev returns them). */
export function stubJevAsk(questions: JudgeQuestion[], postId: string): TrendJevAsk {
  return async () => {
    const rand = seededRandom(`jev:${postId}`);
    const trip = rand() < 0.15;
    const answers: JevRawResult['answers'] = {};
    for (const q of questions) {
      const a = stubAnswer(q, rand, trip);
      if (q.kind === 'score') answers[q.key] = { type: 'score', score: (a as number) - 1 };
      else if (q.kind === 'yesno') answers[q.key] = { type: 'noul', noul: a as number };
      else {
        const rest = q.options!.filter((o) => o !== a);
        answers[q.key] = { type: 'choice', choice: a as string, probabilities: { [a as string]: 0.7, ...(rest[0] ? { [rest[0]]: 0.3 } : {}) } };
      }
    }
    return { answers, usage: { input_tokens: 21_000, output_tokens: 0 }, model: 'jev-stub' };
  };
}

function stubMessage(model: string, text: string, input: number, output: number, cacheRead = 0): Anthropic.Message {
  return {
    id: 'msg_stub',
    type: 'message',
    role: 'assistant',
    model,
    content: [{ type: 'text', text, citations: null }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: {
      input_tokens: input,
      output_tokens: output,
      cache_read_input_tokens: cacheRead,
      cache_creation_input_tokens: 0,
      cache_creation: null,
      server_tool_use: null,
      service_tier: null,
    },
  } as Anthropic.Message;
}

const ALL_QUESTIONS: Map<string, JudgeQuestion> = new Map(
  (['photo', 'carousel', 'reel'] as const).flatMap((format) => judgeQuestions({ format, weekCardTitles: [] })).map((q) => [q.key, q]),
);

function userText(params: Anthropic.MessageCreateParamsNonStreaming): string {
  return params.messages
    .flatMap((m) => (typeof m.content === 'string' ? [m.content] : m.content.map((b) => (b.type === 'text' ? b.text : ''))))
    .join('\n');
}

/**
 * Canned Claude: answers the Haiku judge from its output schema, and the interpret writer with a
 * concrete card. Usage numbers are realistic so the cost lines in the report are exercised.
 */
export function stubCreate(): MessagesCreate {
  return async (params) => {
    const schema = (params as unknown as { output_config?: { format?: { schema?: { properties?: Record<string, unknown> } } } }).output_config?.format?.schema;
    const keys = Object.keys(schema?.properties ?? {});
    const text = userText(params);
    if (keys.includes('hook_words')) {
      const card = {
        hook_words: 'POV: your boss just discovered ChatGPT',
        hook_type: 'relatable pain',
        skeleton: 'Slide 1 sets up the office scene; slides 2–3 escalate the requests; the last slide lands the twist.',
        look: 'Flat colour slides, one bold line of white text centred, no photos.',
        tone: 'dry, knowing',
        why_it_worked: ['The first line names a boss everyone has had', 'Comments tag coworkers ("this is literally me every monday")'],
        borrow_how: 'Keep the escalating-requests structure and tell it about a new AI tool in our charcoal look.',
        borrow_what_angle: 'No news to borrow; the angle is the shared workplace moment.',
        borrow_what_facts: [],
        audience_fit: 'Fits people 15–45 getting better at AI at work: the joke assumes they use ChatGPT daily.',
      };
      return stubMessage(params.model, JSON.stringify(card), 2_000, 1_400, 9_000);
    }
    const rand = seededRandom(`haiku:${text}`);
    const trip = rand() < 0.15;
    const out: Record<string, number | string> = {};
    for (const key of keys) {
      const q = ALL_QUESTIONS.get(key);
      out[key] = q ? stubAnswer(q, rand, trip) : 0.5;
    }
    return stubMessage(params.model, JSON.stringify(out), 2_500, 900, 8_000);
  };
}
