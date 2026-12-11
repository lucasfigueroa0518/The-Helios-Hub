/**
 * The Wild Card worker's clock and claim logic (lib/wild-card/hub/clock.ts) with a stub database and a stub engine.
 * No database, no model call.
 */
import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { SETTING_DEFAULTS, type RunKind, type WildCardRunRow, type WildCardSeedRow, type WildCardSettings } from '@/lib/wild-card/db/types';
import { dayBefore, fillDue, FILL_EVERY_MS, nightWindow, nyDate, nyHour, workerTick, type WorkerDeps } from '@/lib/wild-card/hub/clock';
import { trendStepFrom, TREND_TIMEOUT_MS } from '@/lib/wild-card/hub/trend-step';

const run = (id: string, kind: RunKind, createdAt: string): WildCardRunRow => ({
  id, kind, ref: `ref-${id}`, state: 'queued', stopReason: null, made: 0, costUsd: 0, payload: {}, startedAt: null, finishedAt: null, createdAt,
});
const seed = (id: string, createdAt: string): WildCardSeedRow => ({
  id, topic: 't', link: null, format: null, notes: null, imagePaths: [], state: 'queued', ideaId: null, postId: null, costUsd: 0, error: null, createdBy: null, createdAt,
});

/** A stub database and engine: queued rows, the night ledger, and a record of every call in order. */
function stub(o: { settings?: Partial<WildCardSettings>; runs?: WildCardRunRow[]; seeds?: WildCardSeedRow[]; nights?: string[]; fail?: string } = {}) {
  const settings = { ...SETTING_DEFAULTS, ...o.settings };
  const runs = [...(o.runs ?? [])];
  const seeds = [...(o.seeds ?? [])];
  const nights = new Set(o.nights ?? []);
  const calls: string[] = [];
  const finished: Record<string, string> = {};
  const spent: Record<string, number> = {};
  let active = 0;
  let maxActive = 0;
  const job = async <T>(name: string, value: T, tally: { costUsd: number }): Promise<T> => {
    tally.costUsd += 0.25;
    active += 1;
    maxActive = Math.max(maxActive, active);
    calls.push(name);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active -= 1;
    if (o.fail === name.split(':')[0]) throw new Error(`${name} broke`);
    return value;
  };
  const deps: WorkerDeps = {
    readSettings: async () => settings,
    claimRun: async (kinds) => {
      const next = runs.filter((r) => kinds.includes(r.kind)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      if (!next) return null;
      runs.splice(runs.indexOf(next), 1);
      return next;
    },
    claimSeed: async () => seeds.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).shift() ?? null,
    startNight: async (date) => {
      if (nights.has(date)) return null;
      nights.add(date);
      return { id: `night-${date}` };
    },
    finishRun: async (id, f) => void ((finished[id] = f.state), (spent[id] = f.costUsd)),
    finishSeed: async (id, f) => void ((finished[id] = f.state), (spent[id] = f.costUsd)),
    runNight: ({ runId, tally }) => job(`night:${runId}`, { made: ['p1'], skipped: null, costUsd: 1.5 }, tally),
    runSeed: ({ seed: s, tally }) => job(`seed:${s.id}`, { postId: 'p', costUsd: 0.5 }, tally),
    makeNow: ({ run: r, tally }) => job(`make_now:${r.id}`, { postId: 'p', costUsd: 0.5 }, tally),
    revise: ({ run: r, tally }) => job(`revise:${r.id}`, { costUsd: 0.1 }, tally),
    log: () => {},
  };
  return { deps, calls, finished, spent, nights, maxActive: () => maxActive };
}

/** New York wall time to a Date, for a date in winter (EST, -05:00) or summer (EDT, -04:00). */
const ny = (iso: string, offset = '-05:00') => new Date(`${iso}${offset}`);

test('nyDate and nyHour follow New York, not UTC', () => {
  const at = new Date('2026-12-10T05:30:00Z'); // 12:30 AM EST
  assert.equal(nyDate(at), '2026-12-10');
  assert.equal(nyHour(at), 0);
  assert.equal(nyDate(new Date('2026-12-10T04:30:00Z')), '2026-12-09');
  assert.equal(dayBefore('2026-03-01'), '2026-02-28');
  assert.equal(dayBefore('2027-01-01'), '2026-12-31');
});

test('the night runs at the hour, once per New York date', async () => {
  const s = stub({ settings: { autoRun: true } });
  assert.deepEqual(await workerTick(s.deps, ny('2026-12-10T00:59:00')), { job: 'none', reason: 'not_night' });
  assert.deepEqual(await workerTick(s.deps, ny('2026-12-10T01:00:00')), { job: 'night', id: 'night-2026-12-10', state: 'done' });
  assert.deepEqual(await workerTick(s.deps, ny('2026-12-10T01:01:00')), { job: 'none', reason: 'night_already_ran' });
  assert.deepEqual(await workerTick(s.deps, ny('2026-12-10T05:59:00')), { job: 'none', reason: 'night_already_ran' });
  assert.deepEqual(await workerTick(s.deps, ny('2026-12-11T01:00:00')), { job: 'night', id: 'night-2026-12-11', state: 'done' });
  assert.deepEqual(s.calls, ['night:night-2026-12-10', 'night:night-2026-12-11']);
});

test('a restart finds the date already recorded and never runs it twice; a failed night is not retried', async () => {
  const restarted = stub({ settings: { autoRun: true }, nights: ['2026-12-10'] });
  assert.deepEqual(await workerTick(restarted.deps, ny('2026-12-10T02:00:00')), { job: 'none', reason: 'night_already_ran' });
  assert.deepEqual(restarted.calls, []);

  const broken = stub({ settings: { autoRun: true }, fail: 'night' });
  assert.deepEqual(await workerTick(broken.deps, ny('2026-12-10T01:00:00')), { job: 'night', id: 'night-2026-12-10', state: 'failed' });
  assert.equal(broken.finished['night-2026-12-10'], 'failed');
  assert.deepEqual(await workerTick(broken.deps, ny('2026-12-10T01:01:00')), { job: 'none', reason: 'night_already_ran' });
  assert.equal(broken.calls.length, 1);
});

test('a worker that was down catches up inside the window, not after it', async () => {
  const late = stub({ settings: { autoRun: true } });
  assert.equal((await workerTick(late.deps, ny('2026-12-10T04:30:00'))).job, 'night');
  const tooLate = stub({ settings: { autoRun: true } });
  assert.deepEqual(await workerTick(tooLate.deps, ny('2026-12-10T06:00:00')), { job: 'none', reason: 'not_night' });
  assert.deepEqual(await workerTick(tooLate.deps, ny('2026-12-10T15:00:00')), { job: 'none', reason: 'not_night' });
});

test('nothing runs at night while auto_run is off; turning it on inside the window runs that night', async () => {
  const s = stub({ settings: { autoRun: false } });
  assert.deepEqual(await workerTick(s.deps, ny('2026-12-10T01:00:00')), { job: 'none', reason: 'auto_run_off' });
  assert.equal(s.nights.size, 0);
  assert.deepEqual(s.calls, []);
  (await s.deps.readSettings()).autoRun = true;
  assert.equal((await workerTick(s.deps, ny('2026-12-10T02:00:00'))).job, 'night');
});

test('DST: spring forward and fall back both run the night exactly once', async () => {
  // 2026-03-08: 2:00 AM EST jumps to 3:00 AM EDT. With the night at 2, 3:00 EDT is still in the window.
  const spring = stub({ settings: { autoRun: true, nightHourNy: 2 } });
  assert.deepEqual(await workerTick(spring.deps, new Date('2026-03-08T06:59:00Z')), { job: 'none', reason: 'not_night' }); // 1:59 EST
  assert.equal((await workerTick(spring.deps, new Date('2026-03-08T07:00:00Z'))).job, 'night'); // 3:00 EDT
  assert.equal(nightWindow(new Date('2026-03-08T07:00:00Z'), 2).nightDate, '2026-03-08');

  // 2026-11-01: 1:00–1:59 AM happens twice (EDT, then EST). Both belong to the same date.
  const fall = stub({ settings: { autoRun: true } });
  assert.equal((await workerTick(fall.deps, new Date('2026-11-01T05:10:00Z'))).job, 'night'); // 1:10 EDT
  assert.deepEqual(await workerTick(fall.deps, new Date('2026-11-01T06:10:00Z')), { job: 'none', reason: 'night_already_ran' }); // 1:10 EST
  assert.equal(fall.calls.length, 1);
});

test('a window that crosses midnight belongs to the date it opened on', () => {
  assert.deepEqual(nightWindow(ny('2026-12-10T23:30:00'), 23), { open: true, nightDate: '2026-12-10' });
  assert.deepEqual(nightWindow(ny('2026-12-11T01:30:00'), 23), { open: true, nightDate: '2026-12-10' });
  assert.deepEqual(nightWindow(ny('2026-12-11T04:00:00'), 23), { open: false, nightDate: '2026-12-10' });
  assert.deepEqual(nightWindow(ny('2026-07-10T01:00:00', '-04:00'), 1), { open: true, nightDate: '2026-07-10' });
});

test('claim order: revise, then "Make it", then seeds, oldest first within each; queued clicks go before the night', async () => {
  const s = stub({
    settings: { autoRun: true },
    runs: [run('m2', 'make_now', '2026-12-10T00:03:00Z'), run('r1', 'revise', '2026-12-10T00:05:00Z'), run('m1', 'make_now', '2026-12-10T00:01:00Z')],
    seeds: [seed('s2', '2026-12-10T00:02:00Z'), seed('s1', '2026-12-10T00:00:00Z')],
  });
  const at = ny('2026-12-10T01:00:00');
  for (let i = 0; i < 6; i++) await workerTick(s.deps, at);
  assert.deepEqual(s.calls, ['revise:r1', 'make_now:m1', 'make_now:m2', 'seed:s1', 'seed:s2', 'night:night-2026-12-10']);
  assert.deepEqual(await workerTick(s.deps, at), { job: 'none', reason: 'night_already_ran' });
  assert.equal(s.finished.r1, 'done');
  assert.equal(s.finished.s1, 'done');
});

test('queued clicks run while auto_run is off; a failed one is marked failed and the next tick moves on', async () => {
  const s = stub({ settings: { autoRun: false }, runs: [run('m1', 'make_now', '2026-12-10T00:01:00Z')], seeds: [seed('s1', '2026-12-10T00:00:00Z')], fail: 'make_now' });
  assert.deepEqual(await workerTick(s.deps, ny('2026-12-10T15:00:00')), { job: 'make_now', id: 'm1', state: 'failed' });
  assert.deepEqual(await workerTick(s.deps, ny('2026-12-10T15:01:00')), { job: 'seed', id: 's1', state: 'done' });
  assert.equal(s.finished.m1, 'failed');
  assert.equal(s.spent.m1, 0.25, 'a failed job is recorded with what it spent before it broke');
  assert.equal(s.spent.s1, 0.5);
  assert.deepEqual(await workerTick(s.deps, ny('2026-12-10T15:02:00')), { job: 'none', reason: 'auto_run_off' });
});

test('one job at a time: each tick runs at most one job and awaits it', async () => {
  const s = stub({ settings: { autoRun: true }, runs: [run('m1', 'make_now', 'a'), run('m2', 'make_now', 'b')], seeds: [seed('s1', 'c')] });
  const first = await workerTick(s.deps, ny('2026-12-10T01:00:00'));
  assert.deepEqual(first, { job: 'make_now', id: 'm1', state: 'done' });
  assert.deepEqual(s.calls, ['make_now:m1']);
  // A loop like the worker's: sequential ticks never overlap.
  for (let i = 0; i < 4; i++) await workerTick(s.deps, ny('2026-12-10T01:00:00'));
  assert.equal(s.maxActive(), 1);
  assert.deepEqual(s.calls, ['make_now:m1', 'make_now:m2', 'seed:s1', 'night:night-2026-12-10']);
});

test('slot fill: after every job, else every 15 minutes', () => {
  assert.equal(fillDue(null, 0, false), true, 'the first tick fills');
  assert.equal(fillDue(0, FILL_EVERY_MS - 1, false), false);
  assert.equal(fillDue(0, FILL_EVERY_MS, false), true);
  assert.equal(fillDue(0, 1, true), true, 'a job may have changed the stock');
});

test('the trend step is killed after its timeout, with a warning; the night goes on', async () => {
  const signals: string[] = [];
  const lines: string[] = [];
  const fake = () => {
    const child = Object.assign(new EventEmitter(), {
      pid: undefined,
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill(sig: string) {
        signals.push(sig);
        if (sig === 'SIGKILL') setImmediate(() => child.emit('close', null));
        return true;
      },
    });
    setImmediate(() => child.stdout.emit('data', Buffer.from('pulling\n')));
    return child as unknown as ChildProcess;
  };
  const dataDir = mkdtempSync(path.join(tmpdir(), 'wc-trend-'));
  try {
    const step = trendStepFrom({ spawnFn: fake, timeoutMs: 20, graceMs: 10 });
    const out = await step({ now: new Date(), runId: 'run-x', capUsd: 1, dataDir, log: (l) => lines.push(l) });
    assert.deepEqual(signals, ['SIGTERM', 'SIGKILL'], 'asked to stop, then killed when it would not');
    assert.equal(out.costUsd, 0);
    assert.equal(out.warnings.length, 1);
    assert.match(out.warnings[0]!, /trend step was stopped after \d+ minutes; the night went on/);
    assert.ok(lines.includes('trend: pulling'));
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
  assert.equal(TREND_TIMEOUT_MS, 45 * 60_000);
});

test('the unit lets the job and its children finish on SIGTERM (KillMode=mixed)', () => {
  const unit = readFileSync(path.join(process.cwd(), 'scripts/gcp/helios-wild-card.service'), 'utf8');
  assert.match(unit, /^KillMode=mixed$/m);
  assert.match(unit, /^KillSignal=SIGTERM$/m);
});

test('the worker wiring: the startup reaper, run ids for cost events, and the slot fill', () => {
  const src = readFileSync(path.join(process.cwd(), 'scripts/wild_card_worker.ts'), 'utf8');
  assert.match(src, /await reapStaleWork\(q\)/);
  assert.match(src, /makeIdeaNow\(\{[^}]*\}, q, ideaId: run\.ref, runId: run\.id \}\)/);
  assert.match(src, /revisePost\(\{[^}]*\}, q, postId: run\.ref, part, instruction, runId: run\.id \}\)/);
  assert.match(src, /fillWildCardSlots\(q, \{ now: new Date\(\) \}\)/);
});
