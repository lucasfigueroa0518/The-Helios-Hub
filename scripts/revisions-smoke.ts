/**
 * One capped live smoke run of the revision agent on a test post, outside the worker queue.
 *
 *   npx tsx scripts/revisions-smoke.ts <vertical> <item_id> '<refs json>' '<message>' [cap_usd=0.85]
 *
 * Makes LIVE model calls: run it only with a person's go-ahead (CLAUDE.md Rule 1). The row is inserted as
 * `running`, so no worker (local or on the VM) claims it; this process runs it with runAgentMessage and the
 * same live client the social worker uses. A hard stop ends the run once its spend (agent and check turns,
 * priced here, plus every tool's recorded spend) passes the cap: the next model call throws and the message
 * ends failed. It changes the post like a box message does; undo it from the hub.
 * Prints the row id, status, spend, note and tool calls. Nothing from the environment is printed.
 */
/* eslint-disable no-console */
import { loadEnvConfig } from '@next/env';

loadEnvConfig(process.cwd(), false, { info: () => {}, error: () => {} });

async function main(): Promise<void> {
  const [vertical, itemId, refsJson, message, capArg] = process.argv.slice(2);
  if (!vertical || !itemId || !refsJson || !message) throw new Error('usage: <vertical> <item_id> <refs json> <message> [cap_usd]');
  const cap = Number(capArg ?? 0.85);
  const { socialQuery } = await import('@/lib/social/store');
  const { newAnthropic } = await import('@/lib/anthropic-client');
  const { anthropicAgentClient, runAgentMessage } = await import('@/lib/revisions/agent');
  const { getRequest } = await import('@/lib/revisions/store');
  const { priceCall } = await import('@/lib/stories/cost');
  const { liveFetchFile } = await import('@/lib/revisions/fetch-file-live');
  const q = await socialQuery();

  const { rows } = await q(
    `INSERT INTO revisions.requests (vertical, item_id, refs, requested_by, instruction, kind, attachments, status, started_at)
     VALUES ($1, $2, $3::jsonb, 'smoke-test', $4, 'message', '[]'::jsonb, 'running', now()) RETURNING id`,
    [vertical, itemId, refsJson, message],
  );
  const id = String((rows[0] as { id: string }).id);
  console.log(`row ${id}`);

  const live = anthropicAgentClient(newAnthropic());
  let turnsUsd = 0;
  let turns = 0;
  const toolsUsd = async () => {
    const r = await q(`SELECT coalesce(sum(spend_usd), 0)::float AS s FROM revisions.tool_calls WHERE message_id = $1 AND tool <> 'render'`, [id]);
    return Number((r.rows[0] as { s: number }).s);
  };
  const client: typeof live = async (req) => {
    // Designer calls bill through the kit's own client (not this one); the row's saved spend catches them when saved.
    const saved = Number(((await q(`SELECT coalesce(spend_usd, 0)::float AS s FROM revisions.requests WHERE id = $1`, [id])).rows[0] as { s: number }).s);
    const spent = Math.max(turnsUsd + (await toolsUsd()), saved);
    if (spent > cap) throw new Error(`smoke cap: $${spent.toFixed(2)} spent, over the $${cap} cap`);
    const res = await live(req);
    turns += 1;
    turnsUsd += priceCall(req.model, res.usage as never).usd;
    return res;
  };

  const row = await getRequest(q, id);
  if (!row) throw new Error('inserted row not found');
  const t0 = Date.now();
  await runAgentMessage(
    {
      q,
      client,
      notify: async () => {},
      now: () => new Date(),
      log: (m, f) => (m.includes('turn') ? console.log(m, JSON.stringify(f ?? {})) : undefined),
      fetchFile: (v, f) => liveFetchFile(v, f),
    },
    row,
  );
  const end = await getRequest(q, id);
  const calls = await q(`SELECT seq, tool, ok, spend_usd, left(summary, 160) AS s FROM revisions.tool_calls WHERE message_id = $1 ORDER BY seq`, [id]);
  console.log(JSON.stringify({ id, status: end?.status, spendUsd: end?.spendUsd, turns, turnsUsd: +turnsUsd.toFixed(3), toolsUsd: +(await toolsUsd()).toFixed(3), secs: Math.round((Date.now() - t0) / 1000), note: end?.note }, null, 1));
  for (const c of calls.rows as { seq: number; tool: string; ok: boolean; spend_usd: number; s: string }[]) console.log(`${c.seq} ${c.tool} ${c.ok ? 'ok' : 'FAIL'} $${Number(c.spend_usd).toFixed(3)} ${c.s}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
