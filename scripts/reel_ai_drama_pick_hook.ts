/**
 * Pick the opening hook for a made Reel AI Drama reel, the way the director does it in a new plan (2026-12-17 pilot):
 * the hook options code offers for the reel's own pictures, the director's own hook instructions (director.md § The
 * opening hook and HARD CONSTRAINT 18), one model call that fills `{ id, charged, beats, labels }`, then `resolveHook`,
 * which drops anything outside the option or not in the script. For scripts/reel_ai_drama_remaster.ts --hook.
 *
 *   env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL \
 *     npx tsx --env-file=.env.local scripts/reel_ai_drama_pick_hook.ts <saved project> --job <job id> --out hook.json [--dry]
 *   … scripts/reel_ai_drama_pick_hook.ts --bare <export dir> --out hook.json [--dry]
 *
 * `--bare`: a reel whose project is gone, from its export (.explainers-local/reel-ai-drama/bare/<job>/): the inventory cut
 * to the pictures back in media/, frame 1's words from SCRIPT.md timed by words.json (render/bare.ts), the cast's roles from
 * its fact_sheet.json. Everything else is the same.
 * One call on the director's model, its stable prefix cached. `--dry` prints the options and the prompt size, no call.
 * The job's fact sheet (for the cast's roles) is read in one read-only transaction. Never writes the DB or the bucket.
 */
import Anthropic from '@anthropic-ai/sdk';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { cachedSystemText, withToolCache } from '@/lib/anthropic-cache';
import { hookOptions, resolveHook } from '@/lib/reel-ai-drama/hooks/eligibility';
import { DEFAULT_SETTINGS } from '@/lib/reel-ai-drama/settings';
import { HOOK_IDS, type FactSheet, type HookChoice, type VisualsInventory } from '@/lib/reel-ai-drama/types';
import { DRAMA_REEL_SPEED } from '@/lib/reel-ai-drama/reel-speed';
import { alignWords, presentInventory, scriptVoices, type PlanFrameLike, type Word } from '@/lib/reel-ai-drama/render/bare';

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const bare = arg('--bare') ? path.resolve(arg('--bare')!) : null;
const project = bare ?? path.resolve(process.argv[2] ?? '');
const jobId = arg('--job') ?? (bare ? path.basename(bare) : undefined);
const out = arg('--out');
const ok = bare ? fs.existsSync(path.join(bare, 'inventory.json')) && fs.existsSync(path.join(bare, 'words.json')) : fs.existsSync(path.join(project, 'assets', 'inventory.json'));
if (!ok || !jobId || !out) {
  console.error('usage: reel_ai_drama_pick_hook.ts <saved project> --job <job id> --out hook.json [--dry]\n       reel_ai_drama_pick_hook.ts --bare <export dir> --out hook.json [--dry]');
  process.exit(2);
}

/** The director's own hook instructions: § The opening hook and HARD CONSTRAINT 18, verbatim. */
function hookInstructions(): string {
  const md = fs.readFileSync(path.join(process.cwd(), 'explainers', 'reel-ai-drama', 'prompts', 'director.md'), 'utf8');
  const section = md.slice(md.indexOf('## The opening hook'), md.indexOf('\n## ', md.indexOf('## The opening hook') + 5));
  const rule = md.slice(md.indexOf('18. Hook, in the first plan'), md.indexOf('\n19. ') > 0 ? md.indexOf('\n19. ') : undefined);
  return `You choose the opening hook of a finished true-story reel, as its director does.\n\n${section.trim()}\n\n## HARD CONSTRAINT\n${rule.trim()}\n\nCall submit_hook once.`;
}

/** The fact sheet's cast roles, read in one read-only transaction (never a session SET). */
function castRoles(job: string): string[] {
  if (!/^[0-9a-f-]{36}$/.test(job) || !process.env.DATABASE_URL) return [];
  const sql = `BEGIN READ ONLY; SELECT content FROM reel_ai_drama.artifacts WHERE job_id = '${job}' AND kind = 'fact_sheet' AND content IS NOT NULL ORDER BY created_at DESC LIMIT 1; ROLLBACK;`;
  const r = spawnSync('psql', [process.env.DATABASE_URL, '-X', '-A', '-t', '-c', sql], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const text = r.stdout ?? '';
  const from = text.indexOf('{');
  const to = text.lastIndexOf('}');
  if (from < 0 || to < from) return [];
  const facts = JSON.parse(text.slice(from, to + 1)) as FactSheet;
  return (facts.cast ?? []).map((c) => `${c.name}: ${String(c.role ?? '')}`).filter((s) => !s.endsWith(': '));
}

/** The export's pieces: the inventory cut to media/, frame 1's script words (timed ×speed, for the report), its fact sheet's roles. */
function bareInputs(dir: string) {
  const plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')) as { frames: PlanFrameLike[] };
  const heard = (JSON.parse(fs.readFileSync(path.join(dir, 'words.json'), 'utf8')) as { words: Word[] }).words;
  const voices = scriptVoices(fs.readFileSync(path.join(dir, 'SCRIPT.md'), 'utf8'));
  const first = [...plan.frames].sort((a, b) => Number(a.n) - Number(b.n))[0]!;
  const all = alignWords([...plan.frames].sort((a, b) => Number(a.n) - Number(b.n)).map((f) => voices.get(Number(f.n)) ?? '').join(' '), heard);
  const n1 = (voices.get(Number(first.n)) ?? '').split(/\s+/).filter(Boolean).length;
  const timed = all.slice(0, n1).map((w) => ({ ...w, start: Math.round(w.start * DRAMA_REEL_SPEED * 1000) / 1000, end: Math.round(w.end * DRAMA_REEL_SPEED * 1000) / 1000 }));
  const inventory = presentInventory(JSON.parse(fs.readFileSync(path.join(dir, 'inventory.json'), 'utf8')) as VisualsInventory, fs.readdirSync(path.join(dir, 'media')));
  const facts = JSON.parse(fs.readFileSync(path.join(dir, 'fact_sheet.json'), 'utf8')) as FactSheet;
  const roles = (facts.cast ?? []).map((c) => `${c.name}: ${String(c.role ?? '')}`).filter((r) => !r.endsWith(': '));
  return { inventory, timed, roles };
}

const fromBare = bare ? bareInputs(bare) : null;
const inventory = fromBare?.inventory ?? (JSON.parse(fs.readFileSync(path.join(project, 'assets', 'inventory.json'), 'utf8')) as VisualsInventory);
const words = fromBare ? fromBare.timed.map((w) => w.text).join(' ') : (() => {
  const timing = fs.readdirSync(path.join(project, 'assets', 'timing')).filter((f) => f.endsWith('.json')).sort()[0]!;
  return (JSON.parse(fs.readFileSync(path.join(project, 'assets', 'timing', timing), 'utf8')).words as { text: string }[]).map((w) => w.text).join(' ');
})();
const script = fs.readFileSync(path.join(project, 'SCRIPT.md'), 'utf8').split('\n').filter((l) => /^ {4}\S/.test(l)).map((l) => l.trim()).join('\n');
const roles = fromBare?.roles ?? castRoles(jobId);
const options = hookOptions(inventory, [], words);
const byId = new Map(inventory.assets.map((a) => [a.id, a]));
const offered = [...new Set(options.flatMap((o) => o.assets))];
const optionsText = JSON.stringify(options, null, 1);
const picturesText = offered.map((id) => { const a = byId.get(id)!; return `${id} | ${a.kind} | ${(a.people ?? []).join(', ') || '-'} | ${String(a.shows ?? '').slice(0, 160)}`; }).join('\n');

const tool: Anthropic.Tool = withToolCache({
  name: 'submit_hook',
  description: 'The opening hook: { id, charged, beats, labels }.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'charged', 'beats', 'labels'],
    properties: {
      id: { type: 'string', enum: [...HOOK_IDS] },
      charged: { type: 'string' },
      beats: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['asset', 'on'], properties: { asset: { type: 'string' }, on: { type: 'string' } } } },
      labels: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'on', 'for'], properties: { text: { type: 'string' }, on: { type: 'string' }, for: { type: ['string', 'null'] } } } },
    },
  },
});
const system = cachedSystemText(hookInstructions());
const user = `The opening line (frame 1's voice): "${words}"\n\nThe whole script:\n${script}\n\nThe cast's roles (fact sheet):\n${roles.join('\n') || '(none)'}\n\nThe pictures (id | kind | people | shows):\n${picturesText}\n\nThe hook options (assets are picture ids above):\n${optionsText}`;

(async () => {
  console.log(`options: ${options.map((o) => o.id).join(', ')}; prompt ≈ ${Math.round((system[0]!.text.length + user.length) / 4)} tokens`);
  if (fromBare) console.log(`bare: ${inventory.assets.length} pictures back; frame 1 (1× render s): ${fromBare.timed.map((w) => `${w.text}@${w.start}`).join(' ')}`);
  if (process.argv.includes('--dry')) return;
  const client = new Anthropic();
  const model = DEFAULT_SETTINGS.director_model;
  const msg = await client.messages.create({ model, max_tokens: 4000, system, tools: [tool], tool_choice: { type: 'auto' }, messages: [{ role: 'user', content: user }] });
  const use = msg.content.find((b) => b.type === 'tool_use');
  if (!use || use.type !== 'tool_use') throw new Error('no submit_hook call');
  const proposed = use.input as HookChoice;
  const hook = resolveHook(proposed, options, { inventory, sources: [], words, script, roles });
  fs.writeFileSync(path.resolve(out), JSON.stringify(hook, null, 1));
  console.log(JSON.stringify({ model, usage: msg.usage, proposed, hook }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
