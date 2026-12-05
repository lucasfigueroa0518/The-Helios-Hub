/**
 * Plan-only check for one-box revisions: replays saved box messages through the editor call and prints
 * the changes it would make. Writes nothing: every database read runs inside one READ ONLY transaction
 * that is rolled back, and no change is run or rendered. It makes one live Sonnet call per message
 * (about 1–2¢ each), so run it only with a human's go-ahead.
 *
 * Usage: npx tsx scripts/revisions_plan_dry_run.ts <revision request id> [...more ids]
 * Env: DATABASE_URL and ANTHROPIC_API_KEY (read from .env.local here or in the main checkout).
 */
import fs from 'node:fs';
import path from 'node:path';

import { Client } from 'pg';

function loadEnv(): void {
  for (const p of [path.join(process.cwd(), '.env.local'), path.join(process.cwd(), '../../.env.local')]) {
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
      if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^"(.*)"$/, '$1');
    }
    return;
  }
}

async function main(): Promise<void> {
  loadEnv();
  const ids = process.argv.slice(2);
  if (!ids.length) throw new Error('Pass one or more revisions.requests ids.');
  const { planEdits } = await import('@/lib/revisions/editor');
  const { descriptionFor } = await import('@/lib/revisions/registry');
  const { newAnthropic } = await import('@/lib/anthropic-client');

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query('BEGIN READ ONLY');
  const q = (text: string, params?: unknown[]) => db.query(text, params as unknown[]);
  const client = newAnthropic();
  let total = 0;
  const out: unknown[] = [];
  try {
    for (const id of ids) {
      const { rows } = await q('SELECT * FROM revisions.requests WHERE id = $1', [id]);
      const row = rows[0];
      if (!row) {
        console.log(`\n=== ${id}: not found`);
        continue;
      }
      const d = descriptionFor(row.vertical);
      const snapshot = d ? await d.load(q, row.refs ?? {}) : null;
      if (!snapshot) {
        console.log(`\n=== ${id} (${row.vertical}): post not found`);
        continue;
      }
      // Earlier messages on this post, oldest first, as the worker sends them.
      const prior = await q(
        `SELECT instruction, status FROM revisions.requests WHERE item_id = $1 AND created_at < $2 AND parent_id IS NULL ORDER BY created_at DESC LIMIT 6`,
        [row.item_id, row.created_at],
      );
      const earlier = prior.rows.reverse().map((r) => ({ text: r.instruction as string, outcome: r.status as string }));
      let usage: unknown = null;
      const res = await planEdits(
        {
          complete: async (req) => {
            const m = await client.messages.create({ model: req.model, max_tokens: req.max_tokens, system: req.system, messages: req.messages });
            usage = m.usage;
            return { text: m.content.map((b) => (b.type === 'text' ? b.text : '')).join(''), usage: m.usage };
          },
        },
        { snapshot, thread: [{ who: 'person', text: row.instruction }], earlier },
      );
      total += res.costUsd;
      console.log(`\n=== ${row.vertical} · post status ${snapshot.status} · ${snapshot.parts.length} parts · $${res.costUsd.toFixed(4)}`);
      console.log(`Typed: ${JSON.stringify(row.instruction)}`);
      if (earlier.length) console.log(`Earlier on this post: ${earlier.length} message(s)`);
      if (res.status === 'ask') {
        console.log(`ASKS: ${res.question}`);
      } else {
        res.changes.forEach((c, i) => {
          const p = c.interpretation;
          console.log(`  ${i + 1}. [${p.part.kind} ${p.part.key}] ${p.fixKind} · stage ${p.stageTag} · ${c.errorCategory}`);
          console.log(`     do: ${p.instruction}${p.args ? `  args ${JSON.stringify(p.args)}` : ''}`);
          console.log(`     log: ${c.errorDetail}`);
        });
        for (const s of res.skipped) console.log(`  SKIPPED: ${s.what} (${s.why})`);
      }
      out.push({ id, vertical: row.vertical, typed: row.instruction, result: res, usage });
    }
  } finally {
    await db.query('ROLLBACK');
    await db.end();
  }
  console.log(`\nTotal editor cost: $${total.toFixed(4)}`);
  const file = process.env.DRY_RUN_OUT;
  if (file) fs.writeFileSync(file, JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
