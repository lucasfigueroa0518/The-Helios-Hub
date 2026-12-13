/**
 * The night's trend + cards step on the server: scripts/wild_card_trend.ts with --db, run to the end
 * of its "interpret" stage (pull, judge, rank, card pool upkeep and admission), as its own process.
 * The script is the one home of the trend stages; the night only bounds its spend and reads what it
 * spent from the run folder's spend.json.
 *
 * ScrapeCreators credits (WILD_CARD_SC_CREDITS, default 150) and Meta calls (WILD_CARD_META_CALLS,
 * default 150) bound the pull; --cap-usd bounds the model calls. A step still running after TREND_TIMEOUT_MS is killed
 * (with its process group) and recorded as a warning; the night carries on with the pool it has.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { TrendStep } from './deps';

/** The arguments the night runs the trend script with. */
export function trendArgs(o: { runId: string; capUsd: number; dataDir: string; env?: NodeJS.ProcessEnv }): string[] {
  const env = o.env ?? process.env;
  const credits = env.WILD_CARD_SC_CREDITS?.trim() || '150';
  const meta = env.WILD_CARD_META_CALLS?.trim() || '150';
  return ['tsx', 'scripts/wild_card_trend.ts', '--db', '--data-dir', o.dataDir, '--run', o.runId, '--until', 'interpret', '--cap-usd', o.capUsd.toFixed(2), '--sc-credits', credits, '--meta-calls', meta];
}

/** The longest the trend step may run before it is killed (a normal night takes a few minutes). */
export const TREND_TIMEOUT_MS = 45 * 60_000;
/** After SIGTERM, how long the step gets to exit before SIGKILL. */
export const TREND_KILL_GRACE_MS = 10_000;

/** Signals the child's whole process group (npx → tsx → node), else the child alone. */
function signal(child: ChildProcess, sig: NodeJS.Signals): void {
  try {
    if (child.pid) process.kill(-child.pid, sig);
    else child.kill(sig);
  } catch {
    try {
      child.kill(sig);
    } catch {
      // already gone
    }
  }
}

export type Spawn = (command: string, args: string[]) => ChildProcess;

const liveSpawn: Spawn = (command, args) => spawn(command, args, { cwd: process.cwd(), env: process.env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });

/** The trend step as a child process; `spawnFn`, `timeoutMs` and `graceMs` are for tests. */
export function trendStepFrom(o: { spawnFn?: Spawn; timeoutMs?: number; graceMs?: number } = {}): TrendStep {
  const run = o.spawnFn ?? liveSpawn;
  const timeoutMs = o.timeoutMs ?? TREND_TIMEOUT_MS;
  const graceMs = o.graceMs ?? TREND_KILL_GRACE_MS;
  return async ({ runId, capUsd, dataDir, log }) => {
    const args = trendArgs({ runId, capUsd, dataDir });
    const tail: string[] = [];
    let timedOut = false;
    const code = await new Promise<number>((resolve) => {
      const child = run('npx', args);
      const keep = (chunk: Buffer) => {
        for (const line of chunk.toString('utf8').split('\n').filter(Boolean)) {
          log(`trend: ${line}`);
          tail.push(line);
          if (tail.length > 20) tail.shift();
        }
      };
      let kill: NodeJS.Timeout | undefined;
      const timer = setTimeout(() => {
        timedOut = true;
        log(`trend: still running after ${Math.round(timeoutMs / 60_000)} minutes; stopping it`);
        signal(child, 'SIGTERM');
        kill = setTimeout(() => signal(child, 'SIGKILL'), graceMs);
      }, timeoutMs);
      const done = (c: number) => {
        clearTimeout(timer);
        if (kill) clearTimeout(kill);
        resolve(c);
      };
      child.stdout?.on('data', keep);
      child.stderr?.on('data', keep);
      child.on('error', (e) => {
        tail.push(e.message);
        done(1);
      });
      child.on('close', (c) => done(c ?? 1));
    });
    const spent = await readFile(path.join(dataDir, 'runs', runId, 'spend.json'), 'utf8')
      .then((t) => Number((JSON.parse(t) as { costUsd?: unknown }).costUsd) || 0)
      .catch(() => 0);
    const warnings = timedOut
      ? [`the trend step was stopped after ${Math.round(timeoutMs / 60_000)} minutes; the night went on with the card pool it had`]
      : code === 0
        ? []
        : [`the trend step stopped (exit ${code}): ${tail.slice(-3).join(' | ').slice(0, 600)}`];
    return { costUsd: spent, warnings };
  };
}

export const trendFromScript: TrendStep = trendStepFrom();
