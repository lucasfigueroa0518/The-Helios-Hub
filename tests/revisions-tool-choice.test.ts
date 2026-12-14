/**
 * Claude Sonnet 5.5 (and the other current models) reject a forced tool_choice ({type:'tool'} or {type:'any'}) with a
 * 400 (Tommy's first live run, revision 22779ea3: every design and edit_html call failed). Every revision model call
 * sends tool_choice auto (or none) and tells the model to answer only by calling its tool. Offline: no live API.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import type Anthropic from '@anthropic-ai/sdk';

import { buildDesignRequest, generalDesigner } from '@/lib/revisions/toolbox/engines/designer';
import { buildWriterRequest } from '@/lib/revisions/toolbox/engines/writer';
import { DESIGN_TOOL_NAME, WRITER_TOOL_NAME } from '@/lib/revisions/toolbox/prompts';
import { DESIGN_SYSTEM } from '@/lib/revisions/kits/stories/live';

const forced = (tc: unknown) => !!tc && typeof tc === 'object' && ['tool', 'any'].includes(String((tc as { type?: unknown }).type));
const systemText = (r: Anthropic.MessageCreateParamsNonStreaming) => (Array.isArray(r.system) ? r.system.map((b) => b.text).join('\n') : String(r.system ?? ''));

test('the general designer request sends no forced tool_choice and says to answer only through its tool', () => {
  const r = buildDesignRequest({ label: 'x', typeDesign: 'd', docs: '', size: { w: 1080, h: 1350 }, part: {}, brief: 'white theme' });
  assert.equal(forced(r.tool_choice), false, JSON.stringify(r.tool_choice));
  assert.match(systemText(r), new RegExp(`Answer only through ${DESIGN_TOOL_NAME}`));
});

test('the general writer request sends no forced tool_choice and says to answer only through its tool', () => {
  const r = buildWriterRequest({ label: 'x', guide: { steps: '', rules: '', fields: '', design: '' } as never, post: {}, element: 'e', fields: [], brief: 'b' });
  assert.equal(forced(r.tool_choice), false, JSON.stringify(r.tool_choice));
  assert.match(systemText(r), new RegExp(`Answer only through ${WRITER_TOOL_NAME}`));
});

test('the Stories design call says to answer only by calling submit_layer', () => {
  assert.match(DESIGN_SYSTEM, /Answer only by calling submit_layer/);
});

test('a designer reply with no tool call is the "returned nothing" failure, not a throw', async () => {
  const adapter = { label: 'x', guide: { design: '' } } as never;
  const field = { path: 'p/html', kind: 'text', design: true, get: () => '' };
  const create = async () => ({ content: [{ type: 'text', text: 'Here is a design.' }], usage: { input_tokens: 1, output_tokens: 1 } }) as unknown as Anthropic.Message;
  const m = { spent: 0, stopped: () => false, halt: () => { throw new Error('halt'); }, spend: () => undefined } as never;
  const res = await generalDesigner(adapter, { create, designDocs: async () => '' })({} as never, { recipe: {}, target: { element: 'e' }, brief: 'b', fields: [field as never] }, m);
  assert.equal((res as { ok?: boolean }).ok, false);
  assert.match((res as { note: string }).note, /returned nothing/);
});

test('no revision model call under lib/revisions forces a tool (source scan)', () => {
  const root = path.join(process.cwd(), 'lib', 'revisions');
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx|mjs|js)$/.test(e.name)) {
        const src = fs.readFileSync(p, 'utf8');
        for (const m of src.matchAll(/tool_choice\s*:\s*\{[^}]*type\s*:\s*['"](tool|any)['"]/g)) hits.push(`${path.relative(process.cwd(), p)}: ${m[0]}`);
      }
    }
  };
  walk(root);
  assert.deepEqual(hits, []);
  // The inline calls name their tool in the instructions instead.
  const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
  assert.match(read('kits/carousels/design-live.ts'), /Answer only by calling submit_slide/);
  assert.match(read('kits/explainers/live.ts'), /Answer only by calling put_fields/);
  assert.match(read('kits/carousels/design-live.ts'), /if \(!html\) return \{ html: '', note: '' \}/);
});
