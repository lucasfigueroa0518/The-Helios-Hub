/**
 * Revisions dry run on real rows: for each content type with a revision kit, the 3 newest posts go through the
 * kit's READ paths (kit.load and its RecipeView, kit.snapshot, kit.view) against the real schema and data, and a
 * per-type pass/fail table is printed. Companion to the offline battery (tests/revisions-all-types.test.ts).
 *
 *   npx tsx scripts/revisions-dryrun.ts                 # every type
 *   npx tsx scripts/revisions-dryrun.ts carousels reels # some types
 *
 * Safety (CLAUDE.md "Read-only DB checks"): one pg Client on DATABASE_URL runs everything inside ONE
 * `BEGIN READ ONLY; … ROLLBACK;` (checked with SHOW transaction_read_only). No session-level SET is ever sent: SET,
 * RESET, DISCARD and set_config throw before reaching the server. Every pg Pool the repo opens (lib/db, explainers)
 * is routed through that client; BEGIN/COMMIT/ROLLBACK from repo code become savepoints inside the read-only
 * transaction, so a write fails on the server even if one slipped through. fetch, http(s), sockets to any host but
 * the database, child processes and file writes outside the temp folder all throw, so no model, storage or render
 * call can happen: a step that needs one is reported as "blocked", not run. ANTHROPIC_API_KEY is blanked.
 * Nothing is printed from the environment.
 *
 * Adding a type: one entry in PICKS (how to find its newest posts and their refs).
 */
/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-explicit-any */
const REPO = process.cwd();
const Module = require('node:module');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const cp = require('node:child_process');
const dns = require('node:dns');

// ── env (never printed) ─────────────────────────────────────────────────────────────────────────────────────────
const { loadEnvConfig } = Module.createRequire(REPO + '/package.json')('@next/env');
loadEnvConfig(REPO, false, { info: () => {}, error: () => {} });
process.env.ANTHROPIC_API_KEY = '';
const DB_URL = process.env.DATABASE_URL;
if (!DB_URL) throw new Error('DATABASE_URL is not set (.env.local)');
const dbHost = new URL(DB_URL).hostname;
const dbPort = Number(new URL(DB_URL).port || 5432);
const dbIps = new Set<string>();

// ── guards: nothing leaves this process but the read-only database connection ─────────────────────────────────
let current = 'setup';
const blocked: string[] = [];
const BLOCKED = 'DRYRUN-BLOCKED';
const block = (what: string): never => {
  blocked.push(`${current}: ${what}`);
  throw new Error(`${BLOCKED} ${what}`);
};
const hostOf = (u: any) => {
  try {
    return new URL(String(u?.url ?? u)).host;
  } catch {
    return u?.host ?? u?.hostname ?? '?';
  }
};
(globalThis as any).fetch = async (u: any) => block(`fetch ${hostOf(u)}`);
for (const m of [http, https]) {
  m.request = (o: any) => block(`http request ${hostOf(o)}`);
  m.get = m.request;
}
const origSockConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (this: any, ...args: any[]) {
  const o = args[0];
  const host = typeof o === 'object' && o ? o.host : args[1];
  const port = typeof o === 'object' && o ? Number(o.port) : Number(o);
  const isPipe = typeof o === 'object' && o && o.path;
  if (!isPipe && !(port === dbPort && (host === dbHost || dbIps.has(String(host))))) block(`socket ${host}:${port}`);
  return origSockConnect.apply(this, args);
};
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  const orig = cp[name];
  cp[name] = function (this: any, cmd: any, ...rest: any[]) {
    if (String(cmd).includes('esbuild')) return orig.call(this, cmd, ...rest); // tsx's own compiler
    return block(`child_process.${name} ${path.basename(String(cmd))}`);
  };
}
const TMP = [os.tmpdir(), fs.realpathSync(os.tmpdir()), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders'];
const writable = (p: any) => {
  const s = path.resolve(String(p));
  return TMP.some((t) => s.startsWith(t)) && !s.startsWith(REPO);
};
for (const name of ['writeFileSync', 'writeFile', 'appendFileSync', 'appendFile', 'mkdirSync', 'mkdir', 'copyFileSync', 'copyFile', 'cpSync', 'cp', 'rmSync', 'rm', 'unlinkSync', 'unlink', 'renameSync', 'rename', 'createWriteStream', 'rmdirSync', 'symlinkSync']) {
  const orig = fs[name];
  if (typeof orig !== 'function') continue;
  fs[name] = function (this: any, p: any, ...rest: any[]) {
    if (!writable(p)) return block(`fs.${name} ${path.relative(REPO, String(p))}`);
    return orig.call(this, p, ...rest);
  };
  const po = fs.promises[name];
  if (typeof po === 'function') {
    fs.promises[name] = function (this: any, p: any, ...rest: any[]) {
      if (!writable(p)) return Promise.reject(new Error(`${BLOCKED} fs.promises.${name}`));
      return po.call(this, p, ...rest);
    };
  }
}

// ── the one read-only connection ───────────────────────────────────────────────────────────────────────────────
const pg = Module.createRequire(REPO + '/package.json')('pg');
let ro: any;
let chain: Promise<unknown> = Promise.resolve();
let spN = 0;
const FORBIDDEN = /^\s*(SET|RESET|DISCARD|START|END|LISTEN|NOTIFY|LOCK|VACUUM|ANALYZE|COPY)\b|\bset_config\s*\(/i;
const sqlLabel = (t: string) => String(t).replace(/\s+/g, ' ').trim().slice(0, 140);
const failedSql: string[] = [];

const rawRo = (text: string, params?: unknown[]) => pg.Client.prototype.query.call(ro, { text, values: params, query_timeout: 30000 });
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const p = chain.then(fn, fn);
  chain = p.catch(() => undefined);
  return p;
};
/** One statement inside its own savepoint, so an error doesn't end the read-only transaction. */
function roQuery(text: string, params?: unknown[]): Promise<any> {
  return serial(async () => {
    if (FORBIDDEN.test(text)) {
      failedSql.push(`[${current}] blocked statement: ${sqlLabel(text)}`);
      throw new Error(`${BLOCKED} statement: ${sqlLabel(text)}`);
    }
    const sp = `dry_${++spN}`;
    await rawRo(`SAVEPOINT ${sp}`);
    try {
      const r = await rawRo(text, params);
      await rawRo(`RELEASE SAVEPOINT ${sp}`);
      return r;
    } catch (e: any) {
      failedSql.push(`[${current}] ${e?.message ?? e}\n    ${sqlLabel(text)}`);
      await rawRo(`ROLLBACK TO SAVEPOINT ${sp}`);
      throw e;
    }
  });
}
/** A pooled client as repo code sees it: its transaction becomes a savepoint inside ours. */
function fakeClient() {
  let depth = 0;
  const name = () => `drytx_${depth}`;
  return {
    query(text: any, params?: any) {
      const t = typeof text === 'string' ? text : text?.text;
      const v = typeof text === 'string' ? params : text?.values;
      const w = String(t).trim().replace(/;$/, '').toUpperCase();
      if (/^BEGIN\b|^START TRANSACTION/.test(w)) {
        depth += 1;
        return serial(() => rawRo(`SAVEPOINT ${name()}`));
      }
      if (w === 'COMMIT' || w === 'END')
        return serial(async () => {
          const r = await rawRo(`RELEASE SAVEPOINT ${name()}`);
          depth -= 1;
          return r;
        });
      if (w === 'ROLLBACK')
        return serial(async () => {
          const r = await rawRo(`ROLLBACK TO SAVEPOINT ${name()}`);
          await rawRo(`RELEASE SAVEPOINT ${name()}`);
          depth -= 1;
          return r;
        });
      return roQuery(t, v);
    },
    release() {},
    on() {},
  };
}
pg.Pool.prototype.query = function (text: any, params?: any) {
  return roQuery(typeof text === 'string' ? text : text?.text, typeof text === 'string' ? params : text?.values);
};
pg.Pool.prototype.connect = async function () {
  return fakeClient();
};
pg.Pool.prototype.end = async function () {};
const origClientConnect = pg.Client.prototype.connect;
pg.Client.prototype.connect = function (this: any, ...a: any[]) {
  if (this !== ro) return block('a second pg Client');
  return origClientConnect.apply(this, a);
};
const q = async (text: string, params?: unknown[]) => ({ rows: (await roQuery(text, params)).rows });

// ── the newest posts of each type ──────────────────────────────────────────────────────────────────────────────
type PostPick = { refs: Record<string, string>; note: string };
const N = 3;
const PICKS: Record<string, () => Promise<PostPick[]>> = {
  carousels: async () => (await q(`SELECT id::text AS id, status FROM social.posts ORDER BY created_at DESC LIMIT ${N}`)).rows.map((r: any) => ({ refs: { postId: r.id }, note: `social.posts ${r.status}` })),
  last_few_days: async () => (await q(`SELECT id::text AS id, status FROM lfd.posts ORDER BY created_at DESC LIMIT ${N}`)).rows.map((r: any) => ({ refs: { lfdPostId: r.id }, note: `lfd.posts ${r.status}` })),
  ai_events: async () => (await q(`SELECT id::text AS id, status FROM ai_events.posts ORDER BY created_at DESC LIMIT ${N}`)).rows.map((r: any) => ({ refs: { aiEventsPostId: r.id }, note: `ai_events.posts ${r.status}` })),
  field_notes: async () => (await q(`SELECT id::text AS id, status FROM field_notes.posts ORDER BY created_at DESC LIMIT ${N}`)).rows.map((r: any) => ({ refs: { fieldNotesPostId: r.id }, note: `field_notes.posts ${r.status}` })),
  stories: async () => (await q(`SELECT id::text AS id, status FROM stories.sets WHERE series = 'morning_download' ORDER BY created_at DESC LIMIT ${N}`)).rows.map((r: any) => ({ refs: { setId: r.id }, note: `stories.sets ${r.status}` })),
  ai_trivia: async () => (await q(`SELECT id::text AS id, status FROM stories.sets WHERE series = 'ai_trivia' ORDER BY created_at DESC LIMIT ${N}`)).rows.map((r: any) => ({ refs: { setId: r.id }, note: `stories.sets ${r.status}` })),
  real_or_ai: async () => (await q(`SELECT id::text AS id, status FROM stories.sets WHERE series = 'real_or_ai' ORDER BY created_at DESC LIMIT ${N}`)).rows.map((r: any) => ({ refs: { setId: r.id }, note: `stories.sets ${r.status}` })),
  reels: async () => (await q(`SELECT id::text AS id, post_idea_id::text AS idea, status FROM reels.video_jobs WHERE status = 'ok' ORDER BY created_at DESC LIMIT ${N}`)).rows.map((r: any) => ({ refs: { videoJobId: r.id, postIdeaId: r.idea }, note: `reels.video_jobs ${r.status}` })),
  explainers: async () => (await q(`SELECT id::text AS id, topic_id::text AS topic, status FROM explainers.jobs WHERE status = 'ok' ORDER BY requested_at DESC LIMIT ${N}`)).rows.map((r: any) => ({ refs: { jobId: r.id, topicId: r.topic }, note: `explainers.jobs ${r.status}` })),
  reel_ai_drama: async () => (await q(`SELECT id::text AS id, status FROM reel_ai_drama.jobs WHERE status = 'ok' ORDER BY requested_at DESC LIMIT ${N}`)).rows.map((r: any) => ({ refs: { jobId: r.id }, note: `reel_ai_drama.jobs ${r.status}` })),
  wild_card: async () => (await q(`SELECT id::text AS id, review_state FROM wild_card.posts WHERE post IS NOT NULL ORDER BY created_at DESC LIMIT ${N}`)).rows.map((r: any) => ({ refs: { wildCardPostId: r.id }, note: `wild_card.posts ${r.review_state}` })),
};

// ── one post through the read paths ───────────────────────────────────────────────────────────────────────────
type Step = 'pass' | 'fail' | 'blocked' | 'n/a';
type Row = { type: string; post: string; load: Step; view: Step; snapshot: Step; kitView: Step; ms: number; notes: string[] };

const short = (e: any) => String(e?.message ?? e).split('\n')[0]!.slice(0, 200);
const isBlocked = (e: any) => String(e?.message ?? e).includes(BLOCKED);

async function timed<T>(fn: () => Promise<T> | T): Promise<{ ms: number; v?: T; e?: any }> {
  const t0 = performance.now();
  try {
    return { ms: Math.round(performance.now() - t0), v: await fn() };
  } catch (e) {
    return { ms: Math.round(performance.now() - t0), e };
  }
}

/** The RecipeView is sound: the type's vertical, the post's status, elements with ids, fields with paths and kinds. */
function viewProblems(type: string, post: any): string[] {
  const out: string[] = [];
  const v = post.view;
  if (!v || v.vertical !== type) out.push(`view.vertical is ${v?.vertical}`);
  if (v?.status !== post.status) out.push(`view.status ${v?.status} ≠ status ${post.status}`);
  if (!Array.isArray(v?.elements) || !v.elements.length) out.push('the view lists no elements');
  const ids = new Set<string>();
  for (const e of v?.elements ?? []) {
    if (!e.id || !e.kind || !e.label) out.push(`element without id/kind/label: ${JSON.stringify(e).slice(0, 80)}`);
    if (ids.has(e.id)) out.push(`duplicate element id ${e.id}`);
    ids.add(e.id);
    for (const f of e.fields ?? []) if (!f.path || !f.kind) out.push(`${e.id}: field without path/kind`);
  }
  const paths = (v?.elements ?? []).flatMap((e: any) => (e.fields ?? []).map((f: any) => f.path));
  const dup = paths.filter((p: string, i: number) => paths.indexOf(p) !== i);
  if (dup.length) out.push(`duplicate field paths: ${[...new Set(dup)].slice(0, 4).join(', ')}`);
  if (!Array.isArray(post.files)) out.push('files is not a list');
  return out;
}

async function runPost(type: string, kit: any, pick: PostPick): Promise<Row> {
  const row: Row = { type, post: `${Object.values(pick.refs)[0]!.slice(0, 8)} (${pick.note})`, load: 'fail', view: 'n/a', snapshot: 'n/a', kitView: 'n/a', ms: 0, notes: [] };
  const t0 = performance.now();
  const ld = await timed(() => kit.load(q, pick.refs));
  if (ld.e || !ld.v) {
    row.notes.push(ld.e ? `load: ${short(ld.e)}` : 'load: returned null for a real row');
    if (ld.e && isBlocked(ld.e)) row.load = 'blocked';
    row.ms = Math.round(performance.now() - t0);
    return row;
  }
  row.load = 'pass';
  const post = ld.v as any;
  const vp = viewProblems(type, post);
  row.view = vp.length ? 'fail' : 'pass';
  row.notes.push(...vp.map((p) => `view: ${p}`));
  row.notes.push(`${post.status}, ${post.view?.elements?.length ?? 0} elements, ${post.files?.length ?? 0} files`);

  const sn = await timed(() => kit.snapshot(q, pick.refs));
  if (sn.e) {
    row.snapshot = isBlocked(sn.e) ? 'blocked' : 'fail';
    row.notes.push(`snapshot: ${short(sn.e)}`);
  } else {
    const s = sn.v as any;
    const ok = s && 'recipe' in s && Array.isArray(s.files);
    row.snapshot = ok ? 'pass' : 'fail';
    if (!ok) row.notes.push('snapshot: not { recipe, files }');
  }

  const meter = { spent: 0, spend(usd: number) { if (usd > 0) throw new Error(`${BLOCKED} spend $${usd}`); } };
  const ctx = { q, refs: pick.refs, post, meter, attachments: [], now: () => new Date() };
  const vw = await timed(() => kit.view(ctx));
  if (vw.e) {
    row.kitView = isBlocked(vw.e) ? 'blocked' : 'fail';
    row.notes.push(`kit.view: ${short(vw.e)}`);
  } else row.kitView = Array.isArray(vw.v) ? 'pass' : 'fail';
  row.ms = Math.round(performance.now() - t0);
  return row;
}

const pad = (s: string, n: number) => (s.length >= n ? s.slice(0, n) : s + ' '.repeat(n - s.length));

async function main() {
  const want = process.argv.slice(2);
  const types = want.length ? want : Object.keys(PICKS);
  for (const t of types) if (!PICKS[t]) throw new Error(`no PICKS entry for ${t} (have: ${Object.keys(PICKS).join(', ')})`);

  ro = new pg.Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false }, application_name: 'revisions-dryrun-readonly' });
  const addrs = await new Promise<string[]>((res) => dns.lookup(dbHost, { all: true }, (_e: any, a: any) => res((a ?? []).map((x: any) => x.address))));
  addrs.forEach((a) => dbIps.add(a));
  await origClientConnect.call(ro);
  await rawRo('BEGIN READ ONLY');
  if ((await rawRo('SHOW transaction_read_only')).rows[0].transaction_read_only !== 'on') {
    await rawRo('ROLLBACK');
    await ro.end();
    throw new Error('the transaction is not read-only; stopped before reading anything');
  }
  console.log('read-only transaction: on\n');

  const rows: Row[] = [];
  try {
    const { KITS } = require(path.join(REPO, 'lib/revisions/kits/index.ts'));
    for (const type of types) {
      current = type;
      const kit = KITS[type];
      if (!kit) {
        rows.push({ type, post: '-', load: 'fail', view: 'n/a', snapshot: 'n/a', kitView: 'n/a', ms: 0, notes: ['no kit in lib/revisions/kits'] });
        continue;
      }
      const rd = await timed(() => kit.ready?.());
      if (rd.e) {
        rows.push({ type, post: '-', load: 'fail', view: 'n/a', snapshot: 'n/a', kitView: 'n/a', ms: rd.ms, notes: [`ready: ${short(rd.e)}`] });
        continue;
      }
      const picks = await timed(PICKS[type]!);
      if (picks.e || !picks.v?.length) {
        rows.push({ type, post: '-', load: 'fail', view: 'n/a', snapshot: 'n/a', kitView: 'n/a', ms: picks.ms, notes: [picks.e ? `pick: ${short(picks.e)}` : 'no posts found'] });
        continue;
      }
      for (const p of picks.v) {
        try {
          rows.push(await runPost(type, kit, p));
        } catch (e) {
          rows.push({ type, post: Object.values(p.refs)[0]!.slice(0, 8), load: 'fail', view: 'n/a', snapshot: 'n/a', kitView: 'n/a', ms: 0, notes: [`crash: ${short(e)}`] });
        }
      }
    }
  } finally {
    current = 'teardown';
    await chain.catch(() => undefined);
    await rawRo('ROLLBACK');
    await ro.end();
  }

  // Per post, then per type. load/view/snapshot must pass; kit.view may be blocked (it signs links or extracts frames).
  console.log(`${pad('type', 14)} ${pad('post', 34)} ${pad('load', 8)} ${pad('view', 8)} ${pad('snapshot', 9)} ${pad('kit.view', 9)} ${pad('ms', 6)} notes`);
  for (const r of rows) console.log(`${pad(r.type, 14)} ${pad(r.post, 34)} ${pad(r.load, 8)} ${pad(r.view, 8)} ${pad(r.snapshot, 9)} ${pad(r.kitView, 9)} ${pad(String(r.ms), 6)} ${r.notes.join(' | ')}`);
  console.log('\n== per type ==');
  let failed = 0;
  for (const type of types) {
    const mine = rows.filter((r) => r.type === type);
    const bad = mine.filter((r) => r.load !== 'pass' || r.view !== 'pass' || r.snapshot === 'fail' || r.kitView === 'fail');
    if (bad.length) failed += 1;
    console.log(`${pad(type, 14)} ${bad.length ? 'FAIL' : 'pass'}  (${mine.length - bad.length}/${mine.length} posts)`);
  }
  if (failedSql.length) console.log(`\n== failed SQL ==\n${failedSql.join('\n')}`);
  if (blocked.length) console.log(`\n== blocked side effects (not run) ==\n${[...new Set(blocked)].join('\n')}`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  console.error('FATAL', short(e));
  process.exitCode = 1;
});
