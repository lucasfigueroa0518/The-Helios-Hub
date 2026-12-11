/**
 * Offline stand-ins for the hub's jobs (tests and dry runs): canned models for the ideator calls
 * with a settable critic and brief, and an Engine whose charter, makers, bucket and trend step are
 * recorded fakes. Nothing here reaches a network, a database, a bucket or a browser.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type Anthropic from '@anthropic-ai/sdk';

import { StepError } from '@/lib/wild-card/ideator/loop';
import { stubIdeatorCreate, stubIdeatorSources } from '@/lib/wild-card/ideator/stub';
import type { CallStats } from '@/lib/wild-card/ideator/types';
import { stubPictureDeps, stubPng } from '@/lib/wild-card/generator/images';
import type { MakePostOptions } from '@/lib/wild-card/generator/make-post';
import type { Post } from '@/lib/wild-card/generator/post-types';
import type { WriteCharterOptions } from '@/lib/wild-card/generator/architect';
import type { Charter, CharterResult } from '@/lib/wild-card/generator/types';
import type { MessagesCreate, SpendTally } from '@/lib/wild-card/trend/llm';

import type { Engine } from './deps';

const stats = (model = 'stub', costUsd = 0): CallStats => ({ model, turns: 1, searches: 0, inputTokens: 0, outputTokens: 0, costUsd });

function message(model: string, content: unknown[], stop: Anthropic.StopReason): Anthropic.Message {
  return {
    id: 'msg_stub_hub',
    type: 'message',
    role: 'assistant',
    model,
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 1_000, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null, server_tool_use: null, service_tier: null },
  } as Anthropic.Message;
}

const textOf = (params: Anthropic.MessageCreateParamsNonStreaming): string => {
  const first = params.messages[0];
  if (!first) return '';
  return typeof first.content === 'string' ? first.content : first.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
};

export interface CannedCreate {
  create: MessagesCreate;
  /** Every request, in order. */
  requests: Anthropic.MessageCreateParamsNonStreaming[];
  /** The idea ids each critic call saw, in order shown. */
  criticSaw: string[][];
}

/**
 * The ideator's canned answers (lib/wild-card/ideator/stub.ts), with the critic's answer and the
 * brief's moment date settable: `critic(ids)` answers for the shown ids (default: rank them all in
 * order); `goodUntil` goes into every brief.
 */
export function cannedCreate(o: { critic?: (ids: string[]) => { cuts: { idea_id: string; reason: string; rule: string; detail: string }[]; ranking: string[] }; goodUntil?: string } = {}): CannedCreate {
  const base = stubIdeatorCreate();
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const criticSaw: string[][] = [];
  const create: MessagesCreate = async (params) => {
    requests.push(params);
    const isCritic = Boolean((params as unknown as { output_config?: { format?: unknown } }).output_config?.format);
    if (isCritic) {
      const ids = [...textOf(params).matchAll(/^## (idea-\d+)$/gm)].map((m) => m[1]!);
      criticSaw.push(ids);
      const a = o.critic ? o.critic(ids) : { cuts: [], ranking: ids };
      const answer = {
        cuts: a.cuts,
        ranking: a.ranking.map((id) => ({ idea_id: id, why: `ranked ${id}` })),
        winner: a.ranking[0] ?? '',
        why: a.ranking.length ? 'the best one' : '',
      };
      return message(params.model, [{ type: 'text', text: JSON.stringify(answer), citations: null }], 'end_turn');
    }
    const m = await base(params);
    if (o.goodUntil !== undefined) {
      for (const b of m.content) if (b.type === 'tool_use' && b.name === 'submit_brief') (b.input as Record<string, unknown>).good_until = o.goodUntil;
    }
    return m;
  };
  return { create, requests, criticSaw };
}

export interface StubEngine extends Engine {
  uploads: string[];
  charters: string[];
  madePosts: { briefId: string; seedImages: string[] | undefined; outDir: string }[];
  trendRuns: number;
}

/**
 * A recorded fake engine. `charterCostUsd` and `postCostUsd` are added to the job's tally the way a
 * real call would; `failCharter(n)` makes the n-th charter (1-based) fail; `download` serves seed images.
 */
export function stubEngine(o: { trendCostUsd?: number; charterCostUsd?: number; postCostUsd?: number; failCharter?: (n: number) => boolean; downloads?: Record<string, Buffer> } = {}): StubEngine {
  const e: StubEngine = {
    uploads: [],
    charters: [],
    madePosts: [],
    trendRuns: 0,
    sources: stubIdeatorSources(),
    architectSources: { banks: [], bankLookup: async () => [] },
    architectSystem: async () => 'stub architect system',
    writeCharter: (async (c: WriteCharterOptions): Promise<CharterResult> => {
      e.charters.push(c.brief.id);
      if (c.tally) c.tally.costUsd += o.charterCostUsd ?? 0;
      if (o.failCharter?.(e.charters.length)) throw new StepError('Architect: the stub charter failed', stats('stub', o.charterCostUsd ?? 0), []);
      const charter = { id: `charter-${c.brief.id}`, briefId: c.brief.id, cardPostId: c.brief.cardPostId } as unknown as Charter;
      return { charter, changeNote: { entries: [] } as unknown as CharterResult['changeNote'], calls: [], stats: stats('stub', o.charterCostUsd ?? 0) };
    }) as unknown as Engine['writeCharter'],
    makePost: (async (m: MakePostOptions): Promise<Post> => {
      const tally: SpendTally | undefined = m.tally;
      if (tally) tally.costUsd += o.postCostUsd ?? 0;
      await mkdir(m.outDir, { recursive: true });
      const png = path.join(m.outDir, 'frame-1.png');
      await writeFile(png, await stubPng(108, 135, [255, 94, 26]));
      e.madePosts.push({ briefId: m.charter.briefId, seedImages: m.seedImages, outDir: m.outDir });
      return {
        id: `${m.charter.id}-post`,
        charterId: m.charter.id,
        briefId: m.charter.briefId,
        cardPostId: m.charter.cardPostId,
        createdAt: (m.now ?? new Date()).toISOString(),
        charter: m.charter,
        words: { slots: [] },
        assets: [],
        composed: { frames: [{ n: 1, html: '<p>stub</p>' }], rendered: [{ n: 1, png }], issues: [], attempts: 1, calls: [], stats: stats() },
        caption: 'Stub caption.',
        review: { checks: [], fixes: [], stats: stats() },
        firstReview: null,
        flags: [],
        recognized: { added: [], wanted: [] },
        costUsd: o.postCostUsd ?? 0,
        stats: [],
      } as unknown as Post;
    }) as unknown as Engine['makePost'],
    pictures: () => stubPictureDeps(),
    upload: async (objectPath) => {
      e.uploads.push(objectPath);
    },
    download: async (objectPath) => {
      const b = o.downloads?.[objectPath];
      if (!b) throw new Error(`stub bucket has no ${objectPath}`);
      return b;
    },
    trend: async () => {
      e.trendRuns += 1;
      return { costUsd: o.trendCostUsd ?? 0, warnings: [] };
    },
    writeWords: (async () => {
      throw new Error('stub engine: writeWords not set');
    }) as unknown as Engine['writeWords'],
    composePost: (async () => {
      throw new Error('stub engine: composePost not set');
    }) as unknown as Engine['composePost'],
    writeCaption: (async () => {
      throw new Error('stub engine: writeCaption not set');
    }) as unknown as Engine['writeCaption'],
    reviewPost: (async () => {
      throw new Error('stub engine: reviewPost not set');
    }) as unknown as Engine['reviewPost'],
  };
  return e;
}

