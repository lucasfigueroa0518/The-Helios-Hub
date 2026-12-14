/**
 * Revisions that do anything: ONE battery every content type's kit must pass, run per type on that type's REAL kit
 * (built with offline stubs by tests/fixtures/revisions/kits/<type>.ts) inside the real agent loop, engine, store,
 * worker claim and box state. A gap in any one type shows up as a failure named after the type.
 *
 * Offline (CLAUDE.md Rule 1): the agent's model is a scripted client, every engine/renderer/storage call is a stub,
 * and Before | After signing talks to an in-process fake of the storage API (no request leaves the process).
 *
 * Adding a type: write tests/fixtures/revisions/kits/<type>.ts exporting `harness: KitHarness`, add one line to TYPES.
 * Run one type: npx tsx --test --test-name-pattern "^carousels" tests/revisions-all-types.test.ts
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, test } from 'node:test';

import { reviseVerbs } from '@/lib/revisions/actions';
import { okLineFor, runAgentMessage, type AgentBlock, type AgentClient, type AgentDeps } from '@/lib/revisions/agent';
import { revisionBoxState, toBoxRow, type BoxRow } from '@/lib/revisions/box-state';
import { CHANGED_AFTER_NOTE, okMessage, undoMessage, WORKER_UNDO, type EngineDeps } from '@/lib/revisions/engine';
import { signShownFiles } from '@/lib/revisions/file-urls';
import { liveSignFiles } from '@/lib/revisions/file-urls-live';
import { CHANGING_TOOLS, type KitCtx, type KitToolName, type LoadedPost, type RevisionKit, type ToolResult } from '@/lib/revisions/kit';
import { KITS } from '@/lib/revisions/kits';
import { clearRegistryForTest, kitCoverageGaps, registerKit, restoreRegistryForTest } from '@/lib/revisions/registry';
import { claimNextRequested, claimPendingUndo, createRequest, getRequest, listForItem, toolCallsOf, type ClaimFilter } from '@/lib/revisions/store';
import { realTools } from '@/lib/revisions/toolbox/create-kit';
import type { RevisionRow, Vertical } from '@/lib/revisions/types';
import { claimAndRunRevisions } from '@/lib/revisions/worker';

import { ctxOf, isNA, NOW, scripted, toolResults, tu, type Call, type Env, type KitHarness, type Note, type Worker } from './fixtures/revisions/kits/harness';

// ── The types ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** One line per type. Loaded lazily, so running one type never loads another's fixture. */
const TYPES: Partial<Record<Vertical, () => Promise<{ harness: KitHarness }>>> = {
  carousels: () => import('./fixtures/revisions/kits/carousels'),
  last_few_days: () => import('./fixtures/revisions/kits/last-few-days'),
  ai_events: () => import('./fixtures/revisions/kits/ai-events'),
  field_notes: () => import('./fixtures/revisions/kits/field-notes'),
  stories: () => import('./fixtures/revisions/kits/stories'),
  ai_trivia: () => import('./fixtures/revisions/kits/ai-trivia'),
  real_or_ai: () => import('./fixtures/revisions/kits/real-or-ai'),
  reels: () => import('./fixtures/revisions/kits/text-on-screen'),
  explainers: () => import('./fixtures/revisions/kits/explainers'),
  reel_ai_drama: () => import('./fixtures/revisions/kits/reel-ai-drama'),
  wild_card: () => import('./fixtures/revisions/kits/wild-card'),
};

// ── Helpers ───────────────────────────────────────────────────────────────────────────────────────────────────────

type AnyTool = { estimateUsd(a: unknown, p: LoadedPost): number; run(ctx: KitCtx, a: unknown): Promise<ToolResult>; notForThisType?: string };
const toolOf = (kit: RevisionKit, name: string) => (kit.tools as Record<string, AnyTool | undefined>)[name];
const isChanging = (name: string) => (CHANGING_TOOLS as readonly string[]).includes(name);
const close = (a: number, b: number, eps = 1e-5) => Math.abs(a - b) <= eps;
/** The recipe as the type compares it ("back as it was"): KitHarness.comparable, or the recipe as is. */
const cmp = (h: KitHarness, recipe: unknown) => (h.comparable ? h.comparable(recipe) : recipe);

/** A fresh database and post; the fixture's kit (optionally wrapped) is the only kit the registry answers with. */
async function withEnv<T>(h: KitHarness, fn: (env: Env) => Promise<T>, wrap?: (k: RevisionKit) => RevisionKit): Promise<T> {
  const env = await h.setup();
  clearRegistryForTest();
  try {
    if (wrap) env.kit = wrap(env.kit);
    await env.kit.ready?.();
    registerKit(env.kit);
    return await fn(env);
  } finally {
    restoreRegistryForTest();
    await env.close();
  }
}

/** The kit with every tool run, restore and unschedule recorded in `events` (order matters for the status guards). */
function instrument(events: string[]) {
  return (kit: RevisionKit): RevisionKit => ({
    ...kit,
    unschedule: async (q, refs) => {
      events.push('unschedule');
      return kit.unschedule(q, refs);
    },
    restore: async (q, refs, snap) => {
      events.push('restore');
      return kit.restore(q, refs, snap);
    },
    tools: Object.fromEntries(
      Object.entries(kit.tools as Record<string, AnyTool>).map(([name, t]) => [
        name,
        {
          ...t,
          estimateUsd: (a: unknown, p: LoadedPost) => t.estimateUsd(a, p),
          run: async (ctx: KitCtx, a: unknown) => {
            events.push(name);
            return t.run(ctx, a);
          },
        },
      ]),
    ) as RevisionKit['tools'],
  });
}

const agentDeps = (env: Env, client: AgentClient): AgentDeps => ({ q: env.q, client, notify: async () => {}, now: NOW, resignAttachment: async () => null });
const engineDeps = (env: Env): EngineDeps => ({ q: env.q, notify: async () => {}, now: NOW });
const load = async (env: Env) => {
  const p = await env.kit.load(env.q, env.refs);
  assert.ok(p, 'the post loads');
  return p;
};

/** Why a message ended as it did: its note and its tool log, for assertion messages. */
async function why(env: Env, row: RevisionRow | null): Promise<string> {
  if (!row) return 'no row';
  const log = await toolCallsOf(env.q, row.id);
  return `${row.status}: ${row.note ?? ''} | ${log.map((c) => `${c.tool}${c.ok ? '' : '✗'}(${(c.summary ?? "").slice(0, 140)})`).join(' → ')}`;
}

async function send(env: Env, client: AgentClient, instruction: string, o: { spendUsd?: number } = {}): Promise<RevisionRow> {
  const r = await createRequest(env.q, { vertical: env.kit.vertical, refs: env.refs, itemId: env.itemId, by: 'tommy', instruction, kind: 'message' });
  let row = await claimNextRequested(env.q);
  assert.equal(row?.id, r.id);
  if (o.spendUsd) {
    await env.q(`UPDATE revisions.requests SET spend_usd = $2 WHERE id = $1`, [r.id, o.spendUsd]);
    row = { ...row!, spendUsd: o.spendUsd };
  }
  await runAgentMessage(agentDeps(env, client), row!);
  return (await getRequest(env.q, r.id))!;
}

async function okAndResume(env: Env, client: AgentClient, id: string): Promise<RevisionRow> {
  const ok = await okMessage(engineDeps(env), env.itemId, id, 'tommy');
  assert.ok(ok.ok, ok.note);
  const row = await claimNextRequested(env.q);
  assert.equal(row?.id, id);
  await runAgentMessage(agentDeps(env, client), row!);
  return (await getRequest(env.q, id))!;
}

const CATEGORY: Record<string, string> = { wording: 'wording_style', visual: 'photo_wrong', remake: 'other' };
/** A step that adds, removes or swaps in an element: it quotes the person asking for it (agent.ts structureRefusal). */
const structural = (c: Call) => c.tool === 'swap_item' || (c.tool === 'arrange' && ['add', 'remove', 'split', 'merge', 'duplicate'].includes(String((c.input as { op?: unknown }).op)));
const call = (c: Call, words?: string) => [tu(c.tool, words && structural(c) ? { ...(c.input as object), because: words } : c.input)];
const reportOf = (n: Note, category: string) => tu('report', { changes: [{ what: n.instruction, errorCategory: category, stageTag: n.stageTag, tools: [...new Set(n.calls.map((c) => c.tool))] }] });
const finish = (n: Note, category: string): AgentBlock[][] => [[tu('render')], [tu('type_checks')], [reportOf(n, category)]];

/**
 * A typical note through the real agent: read, price, the change calls, render (checked), type checks, report. A note whose
 * price is over the line waits for the OK, which the battery gives; the run resumes from the first call not yet run.
 */
async function runNote(env: Env, n: Note, category: string): Promise<{ row: RevisionRow; paused: boolean }> {
  const steps = n.calls.map((c) => ({ tool: c.tool, args: c.input }));
  const first = scripted([[tu('read_post')], [tu('cost', { steps })], ...n.calls.map((c) => call(c, n.instruction)), ...finish(n, category)]);
  let row = await send(env, first.client, n.instruction);
  if (row.status !== 'waiting_ok') return { row, paused: false };
  const done = (await toolCallsOf(env.q, row.id)).filter((c) => c.ok && c.tool !== 'read_post' && c.tool !== 'cost').length;
  const second = scripted([...n.calls.slice(done).map((c) => call(c, n.instruction)), ...finish(n, category)]);
  row = await okAndResume(env, second.client, row.id);
  return { row, paused: true };
}

async function assertApplied(env: Env, n: Note, row: RevisionRow) {
  assert.equal(row.status, 'applied', await why(env, row));
  assert.ok(row.snapshot, 'the message kept a snapshot before its first change');
  assert.ok(row.afterFiles, 'the message kept its after files');
  const changes = (await listForItem(env.q, env.itemId)).filter((r) => r.kind === 'change' && r.messageId === row.id);
  assert.equal(changes.length, 1, 'one change row per reported change');
  const now = await load(env);
  if (n.expect) await n.expect(env, { snapshot: row.snapshot, afterFiles: row.afterFiles ?? null }, now);
  else assert.notDeepEqual(now.recipe, (row.snapshot as { recipe: unknown }).recipe, 'the post changed');
}

// ── Worker routing, read from the worker scripts ──────────────────────────────────────────────────────────────────

const WORKER_FILES: Record<string, Worker> = { 'social_worker.ts': 'social', 'explainers_worker.ts': 'explainers', 'reel_ai_drama_worker.ts': 'drama', 'wild_card_worker.ts': 'wild_card' };

/**
 * Every script under scripts/ that claims revisions (calls claimAndRunRevisions), with every revisions filter it
 * passes (the start-up sweep and the tick), read from the source: `filter: { … }` or `filter: someConst`.
 */
function workerFilters(): Map<string, ClaimFilter[]> {
  const dir = path.join(process.cwd(), 'scripts');
  const out = new Map<string, ClaimFilter[]>();
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    if (!src.includes('claimAndRunRevisions(')) continue;
    const filters: ClaimFilter[] = [];
    for (const m of src.matchAll(/filter:\s*(\{[^{}]*\}|[A-Za-z_]\w*)/g)) {
      let lit = m[1]!;
      if (!lit.startsWith('{')) {
        const def = new RegExp(`const\\s+${lit}\\s*=\\s*(\\{[^{}]*\\})`).exec(src);
        if (!def) continue; // not a revisions filter literal (e.g. an unrelated `filter:` key)
        lit = def[1]!;
      }
      if (!/\b(only|exclude)\b/.test(lit)) continue;
      filters.push(new Function(`return (${lit.replace(/\bas const\b/g, '')});`)() as ClaimFilter);
    }
    out.set(WORKER_FILES[f] ?? f, filters);
  }
  return out;
}

const claims = (f: ClaimFilter, v: string) => (!f.only || f.only === v) && !(f.exclude === undefined ? [] : Array.isArray(f.exclude) ? f.exclude : [f.exclude]).includes(v as Vertical);

// ── Before | After: an in-process fake of the storage API ─────────────────────────────────────────────────────────

const FAKE_HOST = 'sb.fake.test';
type Signed = { bucket: string; key: string };

function signAnswer(method: string, pathname: string, body: string, seen: Signed[]): { status: number; json: unknown } {
  const m = /^\/storage\/v1\/object\/sign\/([^/]+)(?:\/(.+))?$/.exec(pathname);
  if (!m || method !== 'POST') return { status: 404, json: { error: `no fake for ${method} ${pathname}` } };
  const bucket = m[1]!;
  if (m[2]) {
    const key = m[2].split('/').map(decodeURIComponent).join('/');
    seen.push({ bucket, key });
    return key.includes('missing') ? { status: 400, json: { error: 'Object not found' } } : { status: 200, json: { signedURL: `/object/sign/${bucket}/${m[2]}?token=t` } };
  }
  const { paths } = JSON.parse(body) as { paths: string[] };
  return {
    status: 200,
    json: paths.map((p) => {
      seen.push({ bucket, key: p });
      return p.includes('missing') ? { error: 'Object not found', signedURL: null, path: p } : { error: null, signedURL: `/object/sign/${bucket}/${p}?token=t`, path: p };
    }),
  };
}

/** Runs `fn` with https.request and fetch answering only the fake storage host; anything else throws (nothing leaves). */
async function withFakeStorage<T>(fn: (seen: Signed[]) => Promise<T>): Promise<T> {
  const seen: Signed[] = [];
  const env = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  const realRequest = https.request;
  const realFetch = globalThis.fetch;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${FAKE_HOST}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-role';
  (https as { request: unknown }).request = (url: URL | string, opts: { method?: string }, cb: (res: unknown) => void) => {
    const u = new URL(String(url));
    if (u.host !== FAKE_HOST) throw new Error(`blocked a request to ${u.host}`);
    const req = new EventEmitter() as EventEmitter & Record<string, unknown>;
    let body = '';
    req.setTimeout = () => req;
    req.write = (b: Buffer | string) => void (body += String(b));
    req.destroy = (e?: Error) => void req.emit('error', e ?? new Error('destroyed'));
    req.end = () =>
      void setImmediate(() => {
        const a = signAnswer(opts.method ?? 'GET', u.pathname, body, seen);
        const res = new PassThrough() as PassThrough & { statusCode?: number };
        res.statusCode = a.status;
        cb(res);
        res.end(Buffer.from(JSON.stringify(a.json)));
      });
    return req;
  };
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(input instanceof Request ? input.url : String(input));
    if (u.host !== FAKE_HOST) throw new Error(`blocked a fetch to ${u.host}`);
    const a = signAnswer(init?.method ?? 'GET', u.pathname, typeof init?.body === 'string' ? init.body : init?.body ? String(init.body) : '', seen);
    return new Response(JSON.stringify(a.json), { status: a.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    return await fn(seen);
  } finally {
    (https as { request: unknown }).request = realRequest;
    globalThis.fetch = realFetch;
    if (env.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = env.url;
    if (env.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = env.key;
  }
}

// ── Every kit is in the battery ───────────────────────────────────────────────────────────────────────────────────

test('registry: every kit in lib/revisions/kits has a battery entry, and every entry a kit', () => {
  assert.deepEqual(Object.keys(TYPES).sort(), Object.keys(KITS).sort());
});

test('routing: each worker passes the same revisions filter to its start-up sweep and its tick', () => {
  const all = workerFilters();
  assert.ok(all.size >= 3, `found revisions workers: ${[...all.keys()].join(', ')}`);
  for (const [w, fs_] of all) {
    assert.ok(fs_.length >= 1, `${w}: no revisions filter found (it would claim every type)`);
    for (const f of fs_) assert.deepEqual(f, fs_[0], `${w}: its filters differ (${JSON.stringify(fs_)})`);
  }
});

// ── The battery, once per type ────────────────────────────────────────────────────────────────────────────────────

for (const [vertical, loader] of Object.entries(TYPES) as [Vertical, () => Promise<{ harness: KitHarness }>][]) {
  let cached: Promise<KitHarness> | null = null;
  const H = () => (cached ??= loader().then((m) => m.harness));

  describe(vertical, () => {
    // 1. Contract

    test('contract: load returns a status and a view of every element', async () => {
      const h = await H();
      assert.equal(h.vertical, vertical);
      await withEnv(h, async (env) => {
        const post = await load(env);
        assert.ok(['review', 'approved', 'scheduled', 'published', 'rejected', 'preview'].includes(post.status), post.status);
        assert.equal(post.view.vertical, vertical);
        assert.equal(post.view.status, post.status);
        assert.ok(post.view.elements.length > 0, 'the view lists elements');
        for (const e of post.view.elements) {
          assert.ok(e.id && e.kind && e.label, JSON.stringify(e));
          for (const f of e.fields) assert.ok(f.path && f.kind, JSON.stringify(f));
        }
        assert.ok(Array.isArray(post.files));
        const paths = post.view.elements.flatMap((e) => e.fields.map((f) => f.path));
        assert.ok(paths.includes(h.freeSet.path), `freeSet path ${h.freeSet.path} is in the view`);
      });
    });

    test('contract: the fixture kit has the live kit\'s tools; kitCoverageGaps is empty', async () => {
      const h = await H();
      const live = KITS[vertical]!;
      await withEnv(h, async (env) => {
        assert.deepEqual(realTools(env.kit), realTools(live), 'the fixture builds the same kit shape as the live one');
        assert.deepEqual(kitCoverageGaps(env.kit), []);
        assert.deepEqual(kitCoverageGaps(live), []);
        const built = (env.kit as { built?: () => Promise<RevisionKit> }).built;
        if (built) {
          const real = await built();
          assert.deepEqual(realTools(real), realTools(env.kit), 'a lazy kit declares exactly the tools its built kit has');
          assert.deepEqual(kitCoverageGaps(real), []);
        }
      });
    });

    test('contract: snapshot → change → restore round-trips to the same recipe and files', async () => {
      const h = await H();
      await withEnv(h, async (env) => {
        const before = await load(env);
        const snap = await env.kit.snapshot(env.q, env.refs);
        const r = await toolOf(env.kit, 'set')!.run(await ctxOf(env), { path: h.freeSet.path, value: h.freeSet.values[0] });
        assert.ok(r.ok, r.ok ? '' : r.note);
        assert.notDeepEqual((await load(env)).recipe, before.recipe, 'the set changed the post');
        await env.kit.restore(env.q, env.refs, snap);
        const after = await load(env);
        assert.deepEqual(cmp(h, after.recipe), cmp(h, before.recipe));
        assert.deepEqual(after.files, before.files);
        const again = (await env.kit.snapshot(env.q, env.refs)) as { recipe?: unknown };
        const first = snap as { recipe?: unknown };
        assert.deepEqual({ ...again, recipe: cmp(h, again.recipe) }, { ...first, recipe: cmp(h, first.recipe) }, 'a snapshot after restore equals the one before');
      });
    });

    test('contract: every tool the kit offers has a happy path and refusals (bad target, missing field, locked field)', async (t) => {
      const h = await H();
      const probe = await h.setup();
      await probe.kit.ready?.();
      const offered = realTools(probe.kit);
      await probe.close();
      await t.test('the fixture has cases for exactly the tools the kit offers', () => {
        assert.deepEqual(Object.keys(h.tools).sort(), [...offered].sort());
      });
      for (const name of offered) {
        const cases = h.tools[name];
        if (!cases) continue;
        await t.test(name, async (tt) => {
          await withEnv(h, async (env) => {
            for (const kind of ['badTarget', 'missingField', 'lockedField'] as const) {
              await tt.test(kind, async (st) => {
                const c = cases[kind];
                if (isNA(c)) return void st.skip(c.na);
                const before = await load(env);
                const r = await toolOf(env.kit, name)!.run(await ctxOf(env, c.attachments ?? []), c.args);
                assert.equal(r.ok, false, `${name} ${kind} should be refused: ${r.ok ? r.summary : ''}`);
                if (!r.ok) assert.ok((c.errors ?? ['bad_args', 'not_found', 'failed']).includes(r.error), `${r.error}: ${r.note}`);
                assert.deepEqual((await load(env)).recipe, before.recipe, 'a refusal changes nothing');
              });
            }
            await tt.test('happy', async (st) => {
              const c = cases.happy;
              if (isNA(c)) return void st.skip(c.na);
              const before = await load(env);
              const args = typeof c.args === 'function' ? await c.args(env) : c.args;
              const r = await toolOf(env.kit, name)!.run(await ctxOf(env, c.attachments ?? []), args);
              assert.equal(r.ok, true, r.ok ? '' : `${r.error}: ${r.note}`);
              if (isChanging(name) && !c.unchanged) assert.notDeepEqual((await load(env)).recipe, before.recipe, `${name} changed the post`);
            });
          });
        });
      }
    });

    // 2. Status guards

    test('status: an approved or scheduled post is sent back to review before the change', async (t) => {
      const h = await H();
      for (const s of ['approved', 'scheduled'] as const) {
        await t.test(s, async () => {
          const events: string[] = [];
          await withEnv(
            h,
            async (env) => {
              await env.setStatus(s);
              assert.equal((await load(env)).status, s, 'the fixture can put the post in this status');
              const { row } = await runNote(env, h.notes.wording, CATEGORY.wording!);
              await assertApplied(env, h.notes.wording, row);
              const firstChange = events.findIndex(isChanging);
              assert.ok(events.indexOf('unschedule') >= 0 && events.indexOf('unschedule') < firstChange, `sent back before the first change: ${events.join(', ')}`);
              assert.equal((await load(env)).status, 'review');
              assert.match(row.note ?? '', /sent back to review/);
            },
            instrument(events),
          );
        });
      }
    });

    test('status: a post published, rejected or gone mid-run stops the message and is left as it is', async (t) => {
      const h = await H();
      const [v0, v1] = h.freeSet.values;
      for (const s of ['published', 'rejected', 'gone'] as const) {
        await t.test(s, async () => {
          const events: string[] = [];
          await withEnv(h, async (env) => {
            const before = await load(env);
            const s1 = scripted([[tu('set', { path: h.freeSet.path, value: v0 })], [tu('set', { path: h.freeSet.path, value: v1 })], [tu('render')], [tu('type_checks')], [tu('report', { changes: [{ what: 'x', errorCategory: 'typo', stageTag: h.notes.wording.stageTag, tools: ['set'] }] })]], undefined, {
              before: async (n) => {
                if (n === 2) await (s === 'gone' ? env.remove() : env.setStatus(s));
              },
            });
            const row = await send(env, s1.client, 'Change the words');
            assert.equal(row.status, 'failed', await why(env, row));
            assert.match(row.note ?? '', s === 'gone' ? /disappeared/ : new RegExp(`became ${s}`));
            assert.ok(row.snapshot, 'the first change took a snapshot');
            // Ruling 2026-12-11: no restore on published/rejected; a kit's write guard is never bypassed.
            assert.ok(!events.includes('restore'), `the post is not put back: ${events.join(', ')}`);
            assert.doesNotMatch(row.note ?? '', /put back as it was/);
            if (s === 'gone') assert.match(row.note ?? '', /nothing to put back/);
            else {
              assert.match(row.note ?? '', /changes made so far stay on the .*post record/);
              if (s === 'published') assert.match(row.note ?? '', /published copy was not touched/);
              const now = await load(env);
              assert.notDeepEqual(cmp(h, now.recipe), cmp(h, before.recipe), `the first change stays on the post record (note: ${row.note})`);
            }
          }, instrument(events));
        });
      }
      await t.test('published before the message: refused before any model call', async () => {
        await withEnv(h, async (env) => {
          await env.setStatus('published');
          const s1 = scripted([[tu('read_post')]]);
          const row = await send(env, s1.client, 'Change the words');
          assert.equal(row.status, 'failed');
          assert.match(row.note ?? '', /published/);
          assert.equal(s1.agentReqs.length, 0);
        });
      });
    });

    // 3. Scripted agent runs

    for (const which of ['wording', 'visual', 'remake'] as const) {
      test(`note: ${which}`, async (t) => {
        const h = await H();
        const n = h.notes[which];
        if (isNA(n)) return void t.skip(n.na);
        await withEnv(h, async (env) => {
          const { row } = await runNote(env, n, CATEGORY[which]!);
          await assertApplied(env, n, row);
        });
      });
    }

    test('money: a paid step that pushes the estimate over its money line waits for the OK, resumes where it stopped, spend counted once', async () => {
      const h = await H();
      await withEnv(h, async (env) => {
        const before = await load(env);
        const impl = toolOf(env.kit, h.paid.tool)!;
        const est = impl.estimateUsd(h.paid.input, before) + (['write', 'swap_item'].includes(h.paid.tool) ? 0.02 : 0);
        assert.ok(est > 0, `${h.paid.tool} is a paid step (estimate ${est})`);
        const seed = Math.max(0, Math.round((okLineFor(vertical) - est / 2) * 1e6) / 1e6);
        const steps = [{ tool: h.paid.tool, args: h.paid.input }];
        const words = structural(h.paid) ? 'A paid change: replace it with a new one' : 'A paid change';
        const first = scripted([[tu('read_post')], [tu('cost', { steps })], call(h.paid, words)]);
        const waiting = await send(env, first.client, words, { spendUsd: seed });
        assert.equal(waiting.status, 'waiting_ok', await why(env, waiting));
        assert.ok((waiting.estimateUsd ?? 0) > okLineFor(vertical), `estimate ${waiting.estimateUsd}`);
        assert.ok(close(waiting.spendUsd, seed), `nothing paid ran before the OK (spent ${waiting.spendUsd}, seeded ${seed})`);
        assert.deepEqual((await load(env)).recipe, before.recipe, 'the paid step did not run');

        const rep = { what: 'A paid change', errorCategory: 'wording_style', stageTag: h.notes.wording.stageTag, tools: [h.paid.tool] };
        const second = scripted([call(h.paid, words), [tu('render')], [tu('type_checks')], [tu('report', { changes: [rep] })]]);
        const done = await okAndResume(env, second.client, waiting.id);
        assert.equal(done.status, 'applied', await why(env, done));
        const log = await toolCallsOf(env.q, done.id);
        assert.equal(log.filter((c) => c.tool === h.paid.tool && c.ok).length, 1, 'the paid step ran once');
        assert.ok(log.some((c) => c.tool === 'cost'), 'priced before paying');
        const logged = log.reduce((a, c) => a + c.spendUsd, 0);
        assert.ok(close(done.spendUsd, seed + logged), `spend ${done.spendUsd} = seeded ${seed} + logged ${logged} (counted once)`);
        assert.notDeepEqual((await load(env)).recipe, before.recipe, 'the paid step changed the post after the OK');
      });
    });

    test('failure: a tool that throws becomes its result and its step rolls back', async () => {
      const h = await H();
      const events: string[] = [];
      let savedBeforeThrow = false;
      await withEnv(
        h,
        async (env) => {
          const before = await load(env);
          const s1 = scripted([[tu('set', { path: h.freeSet.path, value: h.freeSet.values[0] })], [tu('report', { changes: [] })]]);
          const row = await send(env, s1.client, 'Change the words');
          assert.ok(savedBeforeThrow, 'the wrapped set saved its change before throwing');
          const r = toolResults(s1.agentReqs.at(-1))[0]!;
          assert.equal(r.is_error, true);
          assert.match(JSON.stringify(r.content), /boom after saving/);
          assert.ok(events.includes('restore'), 'the step was put back');
          assert.deepEqual(cmp(h, (await load(env)).recipe), cmp(h, before.recipe), 'the step rolled back');
          // Since the checker round (ef3fdb2d) an empty report is refused and the agent goes round again; the scripted client has no
          // more turns, so the message ends failed, never applied. The post was put back and nothing was kept.
          assert.equal(row.status, 'failed', await why(env, row));
        },
        (kit) => {
          const inner = instrument(events)(kit);
          const set = toolOf(kit, 'set')!;
          return {
            ...inner,
            tools: {
              ...inner.tools,
              set: {
                ...set,
                run: async (ctx: KitCtx, a: unknown) => {
                  const r = await set.run(ctx, a);
                  savedBeforeThrow = r.ok;
                  throw new Error('boom after saving');
                },
              },
            } as RevisionKit['tools'],
          };
        },
      );
    });

    test('failure: a check that misses sends the agent round again until it passes', async () => {
      const h = await H();
      const [v0, v1] = h.freeSet.values;
      await withEnv(h, async (env) => {
        const s1 = scripted(
          [
            [tu('set', { path: h.freeSet.path, value: v0 })],
            [tu('render')],
            [tu('type_checks')],
            [tu('report', { changes: [{ what: 'Words', errorCategory: 'typo', stageTag: h.notes.wording.stageTag, tools: ['set'] }] })],
            [tu('set', { path: h.freeSet.path, value: v1 })],
            [tu('render')],
            [tu('type_checks')],
            [tu('report', { changes: [{ what: 'Words', errorCategory: 'typo', stageTag: h.notes.wording.stageTag, tools: ['set'] }] })],
          ],
          [{ done: [], misses: ['Still the old words.'], unasked: [] }, { done: ['Words'], misses: [], unasked: [] }],
        );
        const row = await send(env, s1.client, 'Change the words');
        assert.equal(row.status, 'applied', await why(env, row));
        assert.equal(s1.checkReqs.length, 2);
        const log = await toolCallsOf(env.q, row.id);
        assert.equal(log.filter((c) => c.tool === 'report')[0]!.ok, false, 'report waits for a passing check');
        assert.doesNotMatch(row.note ?? '', /Still not as asked/);
      });
    });

    test('failure: a second message on the same post gets 409 while one runs or an Undo is pending', async () => {
      const h = await H();
      await withEnv(h, async (env) => {
        const verbs = reviseVerbs({ vertical, query: async () => env.q, itemOf: async () => env.itemId, notify: async () => {} });
        const one = await verbs.revise!(env.refs, 'tommy', { instruction: 'one' });
        assert.ok(one.ok, one.note);
        for (const status of ['requested', 'running', 'waiting_ok']) {
          await env.q(`UPDATE revisions.requests SET status = $1`, [status]);
          const out = await verbs.revise!(env.refs, 'tommy', { instruction: 'two' });
          assert.equal(out.status, 409, `${status}: ${out.note}`);
        }
        await env.q(`UPDATE revisions.requests SET status = 'applied', undone_by = 'tommy', undone_at = NULL, snapshot = '{"recipe":{},"files":[]}'::jsonb`);
        const pending = await verbs.revise!(env.refs, 'tommy', { instruction: 'two' });
        assert.equal(pending.status, 409, pending.note);
        assert.match(pending.note ?? '', /Undo/);
        await env.q(`UPDATE revisions.requests SET undone_by = NULL`);
        assert.ok((await verbs.revise!(env.refs, 'tommy', { instruction: 'three' })).ok, 'free again once nothing is in flight');
      });
    });

    // 4. Undo

    /** Runs the type's Undo where it runs: on the hub, or asked for on the hub and run by the owning worker. */
    async function undoWhereItRuns(env: Env, h: KitHarness, id: string) {
      const out = await undoMessage(engineDeps(env), env.itemId, id, 'tommy');
      if (!WORKER_UNDO.has(vertical)) return out;
      if (!out.ok) return out;
      const own = workerFilters().get(h.worker)?.[0];
      assert.ok(own, `the ${h.worker} worker has a revisions filter`);
      assert.equal(await env.q(`SELECT 1 FROM revisions.requests WHERE id = $1 AND undone_by IS NOT NULL AND undone_at IS NULL`, [id]).then((r) => r.rows.length), 1, 'only asked for on the hub');
      for (const [w, f] of workerFilters()) if (w !== h.worker) assert.equal(await claimPendingUndo(env.q, f[0]!), null, `the ${w} worker does not claim this Undo`);
      const n = await claimAndRunRevisions({ q: env.q, complete: async () => assert.fail('no model'), notify: async () => {}, now: NOW, filter: own });
      assert.equal(n, 1, 'the owning worker claimed the Undo');
      return out;
    }

    test('undo: Undo restores the snapshot, where the type runs it (hub, or worker for explainers and AI Drama)', async () => {
      const h = await H();
      // A type with its own worker undoes there (engine.ts WORKER_UNDO); the social worker's types undo on the hub.
      assert.equal(WORKER_UNDO.has(vertical), h.worker !== 'social', `${vertical} undoes on ${WORKER_UNDO.has(vertical) ? 'the worker' : 'the hub'}, but its worker is ${h.worker}`);
      await withEnv(h, async (env) => {
        const before = await load(env);
        const { row } = await runNote(env, h.notes.wording, CATEGORY.wording!);
        assert.equal(row.status, 'applied', await why(env, row));
        if (WORKER_UNDO.has(vertical)) {
          const asked = await undoMessage(engineDeps(env), env.itemId, row.id, 'tommy');
          assert.ok(asked.ok, asked.note);
          assert.notDeepEqual((await load(env)).recipe, before.recipe, 'the hub only asked for the Undo; the post is unchanged until the worker runs it');
          await env.q(`UPDATE revisions.requests SET undone_by = NULL WHERE id = $1`, [row.id]); // let undoWhereItRuns ask again
        }
        const out = await undoWhereItRuns(env, h, row.id);
        assert.ok(out.ok, out.note);
        const now = await load(env);
        assert.deepEqual(cmp(h, now.recipe), cmp(h, before.recipe));
        assert.deepEqual(now.files, before.files);
        const rows = await listForItem(env.q, env.itemId);
        assert.equal(rows.find((r) => r.id === row.id)!.status, 'undone');
        assert.ok(rows.filter((r) => r.kind === 'change').every((r) => r.status === 'undone'));
      });
    });

    test('undo: refused when the post\'s files changed after the message', async (t) => {
      const h = await H();
      await t.test('on the hub', async () => {
        await withEnv(h, async (env) => {
          const { row } = await runNote(env, h.notes.wording, CATEGORY.wording!);
          assert.equal(row.status, 'applied', await why(env, row));
          const applied = await load(env);
          await env.changeFilesOutside();
          const changed = await load(env);
          assert.notDeepEqual(changed.files, applied.files, 'the fixture moved the files on');
          const out = await undoMessage(engineDeps(env), env.itemId, row.id, 'tommy');
          assert.equal(out.ok, false);
          assert.equal(out.note, CHANGED_AFTER_NOTE);
          assert.deepEqual((await load(env)).recipe, changed.recipe, 'nothing was overwritten');
        });
      });
      await t.test('on the worker, when the files move after the Undo was asked for', async (st) => {
        if (!WORKER_UNDO.has(vertical)) return void st.skip('this type undoes on the hub');
        await withEnv(h, async (env) => {
          const { row } = await runNote(env, h.notes.wording, CATEGORY.wording!);
          const asked = await undoMessage(engineDeps(env), env.itemId, row.id, 'tommy');
          assert.ok(asked.ok, asked.note);
          await env.changeFilesOutside();
          const changed = await load(env);
          await claimAndRunRevisions({ q: env.q, complete: async () => assert.fail('no model'), notify: async () => {}, now: NOW, filter: workerFilters().get(h.worker)![0]! });
          const back = (await getRequest(env.q, row.id))!;
          assert.equal(back.status, 'applied', 'the message went back to how it was');
          assert.match(back.note ?? '', /Undo did not happen: This post changed after that revision/);
          assert.deepEqual((await load(env)).recipe, changed.recipe);
        });
      });
    });

    test('undo: a failed message with a snapshot offers Undo, and it puts the post back', async () => {
      const h = await H();
      await withEnv(h, async (env) => {
        const before = await load(env);
        const s1 = scripted([[tu('set', { path: h.freeSet.path, value: h.freeSet.values[0] })], [tu('render')]]);
        const client: AgentClient = async (req) => {
          if (req.tools && s1.agentReqs.length === 2) throw new Error('overloaded');
          return s1.client(req);
        };
        const row = await send(env, client, 'Change the words');
        assert.equal(row.status, 'failed', await why(env, row));
        assert.match(row.note ?? '', /could not be reached/);
        assert.ok(row.snapshot, 'it kept the snapshot');
        assert.notDeepEqual((await load(env)).recipe, before.recipe, 'the rendered change stays on the post');
        const box = revisionBoxState((await listForItem(env.q, env.itemId)).map((r) => toBoxRow(r) as BoxRow), { vertical, now: NOW() });
        assert.equal(box.current?.kind, 'failed');
        assert.equal((box.current as { undoMessageId?: string | null }).undoMessageId, row.id, 'the box offers Undo');
        const out = await undoWhereItRuns(env, h, row.id);
        assert.ok(out.ok, out.note);
        assert.deepEqual(cmp(h, (await load(env)).recipe), cmp(h, before.recipe));
      });
    });

    // 5. Routing

    test('routing: claimed by exactly one worker filter, the one that owns the type', async () => {
      const h = await H();
      const owners = [...workerFilters()].filter(([, f]) => f.length && claims(f[0]!, vertical)).map(([w]) => w);
      assert.deepEqual(owners, [h.worker]);
    });

    // 6. Before | After

    test('before|after: shown keys are signed in the type\'s own bucket; links pass through; unsigned keys are dropped', async () => {
      const h = await H();
      await withFakeStorage(async (seen) => {
        const k1 = h.sampleKey;
        const k2 = h.sampleKey.replace(/(\.\w+)$/, '.rev2$1');
        const missing = h.sampleKey.replace(/[^/]+$/, 'missing.jpg');
        const rows = [{ id: 'm1', kind: 'message', createdAt: '2026-12-10T12:00:00Z', beforeFiles: [k1, 'https://cdn.test/a.jpg'], afterFiles: [k2, '/api/social-hub/x.png', missing] }] as unknown as BoxRow[];
        const [out] = await signShownFiles(rows, vertical, liveSignFiles);
        const signed = (k: string) => new RegExp(`^https://${FAKE_HOST.replace(/\./g, '\\.')}/storage/v1/object/sign/${h.signBucket}/${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\?token=t$`);
        assert.equal(out!.beforeFiles!.length, 2, JSON.stringify(out!.beforeFiles));
        assert.match(out!.beforeFiles![0]!, signed(k1));
        assert.equal(out!.beforeFiles![1], 'https://cdn.test/a.jpg');
        assert.equal(out!.afterFiles!.length, 2, `the unsigned key is dropped: ${JSON.stringify(out!.afterFiles)}`);
        assert.match(out!.afterFiles![0]!, signed(k2));
        assert.equal(out!.afterFiles![1], '/api/social-hub/x.png');
        assert.ok(seen.length >= 3, 'every key was sent to sign');
        assert.deepEqual([...new Set(seen.map((s) => s.bucket))], [h.signBucket], 'signed only in the type\'s own bucket');
      });
    });
  });
}
