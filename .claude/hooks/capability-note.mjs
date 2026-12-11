#!/usr/bin/env node
// PostToolUse hook (Edit|Write|MultiEdit): when an agent edits code that a capability note (what a
// making tool can do) or a look note (how a kind of post looks) covers, remind it once per session
// per note to keep that note current.
//
// Notes are `capability.ts` / `<name>.capability.ts` and `<name>.look.ts` files beside
// the code. Each one's `paths` array lists the repo-relative folders and files it covers. The notes
// feed the cards the Wild Card judge and post generator read at run time. See
// lib/capabilities/README.md.
//
// Never blocks, never fails the edit: any error exits 0 silently.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CODE_ROOTS = ['lib', 'app', 'components', 'scripts', 'explainers', 'helios_text_engine'];
const SKIP = new Set(['node_modules', '.next', '.git', 'out', 'dist', '__pycache__']);

const kindOf = (name) =>
  name === 'capability.ts' || name.endsWith('.capability.ts')
    ? 'capability'
    : name.endsWith('.look.ts')
      ? 'look'
      : null;

function readStdin() {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
}

function findNotes(root) {
  const notes = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) walk(path.join(dir, e.name));
      } else if (kindOf(e.name)) {
        notes.push(path.join(dir, e.name));
      }
    }
  };
  for (const r of CODE_ROOTS) walk(path.join(root, r));
  return notes;
}

// watched path (repo-relative folder or file) -> note paths (repo-relative)
function buildIndex(root) {
  const index = {};
  for (const abs of findNotes(root)) {
    const rel = path.relative(root, abs);
    const text = fs.readFileSync(abs, 'utf8');
    const m = text.match(/\bpaths\s*:\s*\[([\s\S]*?)\]/);
    if (!m) continue;
    for (const s of m[1].matchAll(/['"`]([^'"`]+)['"`]/g)) {
      const p = s[1].replace(/\/+$/, '');
      (index[p] ||= []).includes(rel) || index[p].push(rel);
    }
  }
  return index;
}

function main() {
  const input = readStdin();
  const filePath = input?.tool_input?.file_path;
  const root = process.env.CLAUDE_PROJECT_DIR || input?.cwd;
  if (!filePath || !root) return;

  const rel = path.relative(root, path.resolve(root, filePath));
  if (rel.startsWith('..') || path.isAbsolute(rel)) return;
  if (kindOf(path.basename(rel))) return;
  if (rel.startsWith(`lib${path.sep}capabilities${path.sep}`)) return;

  // Per-session cache: the index is built once, reminders are given once per note.
  const session = String(input.session_id || 'nosession').replace(/[^\w-]/g, '');
  const stateDir = path.join(os.tmpdir(), 'helios-capability-notes');
  const stateFile = path.join(stateDir, `${session}.json`);
  let state = {};
  try {
    state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {}
  if (!state.index || Array.isArray(Object.values(state.index)[0]) === false) {
    state.index = buildIndex(root);
  }
  state.reminded ||= [];

  // For each kind, the most specific watched path wins: the file, then its folders, innermost first.
  // Every note of that kind listing that same path is named (a shared file can belong to two looks).
  const found = { capability: [], look: [] };
  let p = rel;
  while (p && p !== '.') {
    for (const note of state.index[p] || []) {
      const kind = kindOf(path.basename(note));
      if (kind && (!found[kind].length || found[kind].at === p)) {
        found[kind].push(note);
        found[kind].at = p;
      }
    }
    const up = path.dirname(p);
    if (up === p) break;
    p = up;
  }
  const fresh = (list) => list.filter((n) => !state.reminded.includes(n));
  const caps = fresh(found.capability);
  const looks = fresh(found.look);
  if (!caps.length && !looks.length) return;

  state.reminded.push(...caps, ...looks);
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify(state));
  } catch {}

  const names = (list) => list.join(' and ');
  const lines = [];
  if (caps.length) {
    lines.push(
      `${names(caps)} describe${caps.length > 1 ? '' : 's'} the making tool this file belongs to. ` +
        `If this change alters what the tool can make, how well, its limits, how far it can be ` +
        `adapted, or where it runs, update that note in the same change.`,
    );
  }
  if (looks.length) {
    lines.push(
      `${names(looks)} describe${looks.length > 1 ? '' : 's'} the house look this file draws. If ` +
        `this change alters what the look is for, what makes it recognisable, its durable assets, ` +
        `or what breaks it, update that note in the same change.`,
    );
  }
  const msg =
    `Notes for ${rel}: ${lines.join(' ')} Plain prose; set 'updated' to today. The Wild Card judge ` +
    `and post generator read these notes at run time. Pure refactors and bug fixes need no update.`;
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: msg } }),
  );
}

try {
  main();
} catch {}
process.exit(0);
