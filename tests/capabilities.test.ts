import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { CAPABILITIES, LOOKS, capabilityCard, houseLooksCard } from '@/lib/capabilities';
import { LOOK_PROSE_FIELDS, PROSE_FIELDS } from '@/lib/capabilities/types';

// Same roots, skips and file names as .claude/hooks/capability-note.mjs.
const ROOT = path.resolve(__dirname, '..');
const CODE_ROOTS = ['lib', 'app', 'components', 'scripts', 'explainers', 'helios_text_engine'];
const SKIP = new Set(['node_modules', '.next', '.git', 'out', 'dist', '__pycache__']);
type Kind = 'capability' | 'look';
const kindOf = (name: string): Kind | null =>
  name === 'capability.ts' || name.endsWith('.capability.ts')
    ? 'capability'
    : name.endsWith('.look.ts')
      ? 'look'
      : null;

function findNoteFiles(): { file: string; kind: Kind }[] {
  const found: { file: string; kind: Kind }[] = [];
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const kind = kindOf(e.name);
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) walk(path.join(dir, e.name));
      } else if (kind) {
        found.push({ file: path.join(dir, e.name), kind });
      }
    }
  };
  for (const r of CODE_ROOTS) walk(path.join(ROOT, r));
  return found;
}

const exists = (p: string) => fs.existsSync(path.join(ROOT, p));

test('registries are not empty and ids are unique across tools and looks', () => {
  assert.ok(CAPABILITIES.length > 0 && LOOKS.length > 0);
  const ids = [...CAPABILITIES, ...LOOKS].map((n) => n.id);
  assert.equal(new Set(ids).size, ids.length, `duplicate ids: ${ids.join(', ')}`);
  for (const id of ids) assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${id}: id must be kebab-case`);
});

test('every capability note has real prose, a date and existing paths', () => {
  for (const n of CAPABILITIES) {
    assert.ok(n.name.trim(), `${n.id}: name is empty`);
    for (const f of PROSE_FIELDS) {
      assert.ok(n[f].trim().length >= 20, `${n.id}: '${f}' needs a real sentence`);
    }
    assert.match(n.updated, /^\d{4}-\d{2}-\d{2}$/, `${n.id}: updated must be YYYY-MM-DD`);
    assert.ok(n.paths.length > 0, `${n.id}: paths is empty`);
    for (const p of n.paths) assert.ok(exists(p), `${n.id}: paths entry '${p}' does not exist`);
  }
});

test('every look note has real prose, existing paths and assets, and real tools', () => {
  const tools = new Set(CAPABILITIES.map((n) => n.id));
  for (const l of LOOKS) {
    assert.ok(l.name.trim(), `${l.id}: name is empty`);
    for (const f of LOOK_PROSE_FIELDS) {
      assert.ok(l[f].trim().length >= 20, `${l.id}: '${f}' needs a real sentence`);
    }
    assert.match(l.updated, /^\d{4}-\d{2}-\d{2}$/, `${l.id}: updated must be YYYY-MM-DD`);
    assert.ok(l.paths.length > 0, `${l.id}: paths is empty`);
    for (const p of l.paths) assert.ok(exists(p), `${l.id}: paths entry '${p}' does not exist`);
    for (const a of l.durableAssets) {
      assert.ok(a.what.trim(), `${l.id}: asset '${a.path}' needs a description`);
      assert.ok(exists(a.path), `${l.id}: asset '${a.path}' does not exist`);
    }
    assert.ok(l.madeWith.length > 0, `${l.id}: madeWith is empty`);
    for (const t of l.madeWith) assert.ok(tools.has(t), `${l.id}: madeWith '${t}' is not a tool id`);
  }
});

test('every note file in the repo is registered', async () => {
  const registries = {
    capability: new Map(CAPABILITIES.map((n) => [n.id, n] as const)),
    look: new Map(LOOKS.map((n) => [n.id, n] as const)),
  };
  const files = findNoteFiles();
  for (const kind of ['capability', 'look'] as const) {
    assert.equal(
      files.filter((f) => f.kind === kind).length,
      registries[kind].size,
      `${kind} registry and ${kind} note files differ in count`,
    );
  }
  for (const { file, kind } of files) {
    const rel = path.relative(ROOT, file);
    const mod = await import(pathToFileURL(file).href);
    // tsx may wrap a CommonJS default export one level deeper.
    const note = mod.default?.default ?? mod.default;
    assert.ok(note?.id, `${rel}: needs a default export`);
    assert.deepEqual(
      registries[kind].get(note.id),
      note,
      `${rel} is not registered: add it to lib/capabilities/index.ts`,
    );
  }
});

test('both cards name every entry and stay small together', () => {
  const tools = capabilityCard();
  const looks = houseLooksCard();
  for (const n of CAPABILITIES) assert.ok(tools.includes(`## ${n.name}`), `tools card is missing ${n.name}`);
  for (const l of LOOKS) assert.ok(looks.includes(`## ${l.name}`), `looks card is missing ${l.name}`);
  // ~4 chars a token; both cards share Jev's ~32k-token prefix with everything else.
  const size = tools.length + looks.length;
  assert.ok(size < 48_000, `cards are ${size} chars together; trim the notes`);
});
