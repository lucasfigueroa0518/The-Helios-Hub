/**
 * The all-types revisions battery's contract (tests/revisions-all-types.test.ts): what each content type's fixture
 * hands the battery so ONE shared set of checks runs on that type's REAL kit, built with offline stubs for its live
 * dependencies (storage, renderer, engines, models). Adding a type = one fixture file in this folder exporting a
 * `harness: KitHarness`, plus one line in the battery's TYPES map.
 *
 * Offline only (CLAUDE.md Rule 1): no model, web_search, Jev or storage call is ever made. Every model and engine
 * is a stub in the fixture; the agent's own model is the battery's scripted client.
 */
import path from 'node:path';

import type { PGlite } from '@electric-sql/pglite';

import type { ActionTarget } from '@/lib/publishing/actions/types';
import type { AgentBlock, AgentClient, AgentRequest } from '@/lib/revisions/agent';
import { htmlProblems } from '@/lib/revisions/toolbox/tools/edit_html';
import { createCostMeter } from '@/lib/revisions/caps';
import type { Attachment, KitCtx, KitToolName, LoadedPost, RevisionKit, ToolError, ToolResult } from '@/lib/revisions/kit';
import type { PostSnapshot, Vertical } from '@/lib/revisions/types';
import type { Query } from '@/lib/social/store/pg';
import { schemaSql } from '@/lib/stories/local-db';

import { openHubTestDb } from '../../social-hub/pglite';

/** One database with every vertical's real schema (the hub test DB) plus the revisions schema. */
export async function openKitDb(opts: Parameters<typeof openHubTestDb>[0] = {}): Promise<{ pg: PGlite; q: Query }> {
  const { pg } = await openHubTestDb(opts);
  await pg.exec(schemaSql(path.join(process.cwd(), 'db', 'revisions_schema.sql')));
  const q: Query = async (text, params) => ({ rows: (await pg.query<Record<string, unknown>>(text, params as unknown[])).rows });
  return { pg, q };
}

/** The spine row a revision message hangs on (social_hub.content_items), created if the type's seed did not make one. */
export async function contentItem(q: Query, vertical: Vertical, nativeRef: string, format: 'feed' | 'reel' | 'story'): Promise<string> {
  const got = await q(`SELECT id::text AS id FROM social_hub.content_items WHERE vertical = $1 AND native_ref = $2`, [vertical, nativeRef]);
  if (got.rows[0]) return String(got.rows[0].id);
  const { rows } = await q(`INSERT INTO social_hub.content_items (vertical, format, native_ref) VALUES ($1, $2, $3) RETURNING id::text AS id`, [vertical, format, nativeRef]);
  return String(rows[0]!.id);
}

/** A post status as the hub's spine says it (approved / scheduled live on social_hub, not on the type's own row). */
export async function setSpineStatus(q: Query, itemId: string, vertical: Vertical, status: 'approved' | 'scheduled' | 'review', slot: string): Promise<void> {
  await q(`DELETE FROM social_hub.schedule WHERE content_item_id = $1`, [itemId]);
  await q(`DELETE FROM social_hub.approvals WHERE content_item_id = $1`, [itemId]);
  if (status === 'review') return;
  await q(`INSERT INTO social_hub.approvals (content_item_id, decision, via) VALUES ($1, 'approved', 'user')`, [itemId]);
  if (status === 'scheduled') {
    await q(
      `INSERT INTO social_hub.schedule (content_item_id, vertical, ny_date, slot, publish_at, status, source) VALUES ($1, $2, '2026-12-12', $3, '2026-12-12T15:00:00Z', 'scheduled', 'user')`,
      [itemId, vertical, slot],
    );
  }
}

/** A live type's post, seeded and wired to its real kit with stub dependencies. One per test (fresh database). */
export type Env = {
  q: Query;
  /** The REAL kit (createXKit / lazyKit) built with the fixture's stub deps. Never the live `KITS` entry. */
  kit: RevisionKit;
  refs: ActionTarget;
  /** social_hub.content_items id of the post. */
  itemId: string;
  /** Puts the post in this status where that type keeps it (its own row, or the spine for approved/scheduled). */
  setStatus(s: PostSnapshot['status']): Promise<void>;
  /** The post disappears (kit.load answers null). */
  remove(): Promise<void>;
  /** A pipeline write after a message (a rebuild, a placed meme): the post's files move on outside the revision. */
  changeFilesOutside(): Promise<void>;
  /** What the stubs saw (fixture-specific), for a note's `expect`. */
  calls: Record<string, unknown>;
  close(): Promise<void>;
};

/** A tool call as the scripted agent sends it. */
export type Call = { tool: string; input: Record<string, unknown> };

/** Not applicable, and why (shown as a skipped subtest). */
export type NA = { na: string };
export const isNA = (x: unknown): x is NA => !!x && typeof x === 'object' && typeof (x as NA).na === 'string';

export type Refusal = { args: Record<string, unknown>; errors?: ToolError[]; attachments?: Attachment[] } | NA;
export type Happy = {
  /** The tool's input; a function reads it off the post (the first element that has HTML, for edit_html). */
  args: Record<string, unknown> | ((env: Env) => Promise<Record<string, unknown>>);
  /** A changing tool's happy path changes the recipe, unless this says why it does not (e.g. a swap that starts a new post). */
  unchanged?: string;
  attachments?: Attachment[];
};

export type ToolCases = {
  happy: Happy | NA;
  /** A target (element/path) the post does not have. */
  badTarget: Refusal;
  /** Required input left out (no path/value, no brief, no op). */
  missingField: Refusal;
  /** A field the type locks (a Real or AI? truth, an Instagram-sent frame). */
  lockedField: Refusal;
};

/** A typical box note: the change calls only. The battery adds read_post, cost, render, type_checks, look and report. */
export type Note = {
  instruction: string;
  calls: Call[];
  stageTag: string;
  /** Checks after the note ended applied. Default: the recipe is no longer the snapshot's. */
  expect?(env: Env, row: { snapshot: unknown; afterFiles: string[] | null }, now: LoadedPost): void | Promise<void>;
};

export type Worker = 'social' | 'explainers' | 'drama' | 'wild_card';

export type KitHarness = {
  vertical: Vertical;
  setup(): Promise<Env>;
  /** One entry per tool the kit really has (realTools); the battery fails on a missing or extra entry. */
  tools: Partial<Record<KitToolName, ToolCases>>;
  /** A free `set` on a text field and two different values (look-miss, throw and status runs use it). */
  freeSet: { path: string; values: [unknown, unknown] };
  notes: { wording: Note; visual: Note | NA; remake: Note | NA };
  /** A paid changing step (estimate > 0) that runs with the stubs. */
  paid: Call;
  /** The private bucket the type's OWN media code stores its files in (not read from file-urls.ts). */
  signBucket: string;
  /** A storage key shaped like the type's files (Before | After signs keys like it). */
  sampleKey: string;
  /** The worker script that must claim this type's revisions. */
  worker: Worker;
  /**
   * The recipe as the type itself compares two of them, when that is not the raw recipe (text on screen keys a frame
   * record by content, recipeKey, because Undo restores a COPY of the old frame row under a new id; the Stories family
   * carries the set's live status inside its recipe). Used only where the battery checks "back as it was": the
   * snapshot round trip, put-back, a rolled-back step and Undo. Default: the recipe as is.
   */
  comparable?(recipe: unknown): unknown;
};

export const NOW = () => new Date('2026-12-10T12:00:00Z');

/** A tool context on the post as it is now. */
export async function ctxOf(env: Env, attachments: readonly Attachment[] = []): Promise<KitCtx> {
  const post = await env.kit.load(env.q, env.refs);
  if (!post) throw new Error('the fixture post did not load');
  return { q: env.q, refs: env.refs, post, meter: createCostMeter(5), attachments, now: NOW };
}

export const okResult = (r: ToolResult): Extract<ToolResult, { ok: true }> => {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}: ${r.note}`);
  return r;
};

// ── The scripted agent ──────────────────────────────────────────────────────────────────────────────────────────

let ids = 0;
export const tu = (name: string, input: unknown = {}): AgentBlock => ({ type: 'tool_use', id: `tu_${++ids}`, name, input });
export type Verdict = { done: string[]; misses: string[]; unasked: string[] };

/**
 * A stub Messages client: a request with tools gets the next scripted turn; the before/after check (no tools) gets the
 * next verdict (the last repeats; default: one thing made, nothing missed). Usage is zero by default, so the message's
 * spend is exactly what its tools metered.
 */
export function scripted(turns: AgentBlock[][], verdicts: Verdict[] = [{ done: ['the change'], misses: [], unasked: [] }], o: { usage?: boolean; before?: (n: number, req: AgentRequest) => void | Promise<void> } = {}) {
  const agentReqs: AgentRequest[] = [];
  const checkReqs: AgentRequest[] = [];
  let i = 0;
  const client: AgentClient = async (req) => {
    const usage = o.usage ? { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } : { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if (!req.tools) {
      checkReqs.push(req);
      const v = verdicts[Math.min(checkReqs.length - 1, verdicts.length - 1)]!;
      return { content: [{ type: 'text', text: JSON.stringify(v) }], stop_reason: 'end_turn', usage };
    }
    agentReqs.push(JSON.parse(JSON.stringify(req)) as AgentRequest);
    await o.before?.(agentReqs.length, req);
    // The agent has no nudge limit now, so a script that runs dry must end the run, not loop it.
    if (i > turns.length + 5) throw new Error('scripted client ran out of turns');
    const turn = turns[i++] ?? [{ type: 'text', text: 'done' }];
    return { content: turn, stop_reason: turn.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage };
  };
  return { client, agentReqs, checkReqs };
}

/** The tool results the agent got, in order, across the whole run (from the last request). */
export function toolResults(req: AgentRequest | undefined): { content: unknown; is_error?: boolean }[] {
  if (!req) return [];
  return req.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => (b as { type: string }).type === 'tool_result') as { content: unknown; is_error?: boolean }[];
}

/**
 * The cases every kit's `edit_html` shares: the happy path rewrites the post's first editable element with its own HTML
 * (a marker added, every placeholder kept); a target the post does not have, and a call with neither html nor brief, are
 * refused. An element already hand-edited can be edited again; what is refused on it is set, write and design (agent.ts).
 */
export const editHtmlCases = (): ToolCases => ({
  happy: {
    args: async (env) => {
      const ctx = await ctxOf(env);
      const store = env.kit.html;
      if (!store) throw new Error('the kit has no HTML store');
      // The first element whose HTML can be saved as it is with a marker added (a cover's template may draw outside links).
      for (const element of store.elements(ctx.post)) {
        const read = await store.htmlOf(ctx, element);
        if ('ok' in read) continue;
        const html = `${read.html}${read.language === 'scene-module' ? '\n// hand edit' : '<!-- hand edit -->'}`;
        if (!htmlProblems(html, read).length) return { target: { element }, html };
      }
      throw new Error('no element on the post can be saved as it is');
    },
  },
  badTarget: { args: { target: { element: 'no-such-element-9' }, html: '<div>x</div>' }, errors: ['not_found', 'bad_args'] },
  missingField: { args: { target: { element: 'no-such-element-9' } }, errors: ['bad_args'] },
  lockedField: { na: 'editing an element that is already hand-edited is allowed; the refusal is for set, write and design on it (agent.ts kitTool)' },
});
