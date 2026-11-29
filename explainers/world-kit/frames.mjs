// The frames of an Explainers 3.0 reel, read from STORYBOARD.md (EX3-52). No DOM, no imports
// beyond Node (and the opener bank's plain data), so try.mjs, mount.mjs, opener-sfx.mjs and the
// worker share one reading.
//
// A frame block is `## Frame N — Name` followed by `- key: value` lines. The frame id is the
// basename of its `src` (compositions/frames/04-analogy.html → 04-analogy); its scene module is
// assets/frames/<id>.js and its composition is compositions/frames/<id>.html.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { CLOSE_EVENTS } from './close-timing.js';
import { ctaLine, pickCta, spokenCta } from './cta-bank.js';
import { openerByKey } from './openers/bank.js';
import { HANDOFF_FRAME, handoffByKey, handoffEvents } from './handoff-bank.js';
import { chosenOpener } from './openers/sound.mjs';

/** `- key: value` fields of one frame block, keys lowercased. */
export function blockFields(block) {
  const fields = {};
  for (const line of String(block).split(/\r?\n/)) {
    const m = /^-\s+([A-Za-z_][\w-]*):\s*(.*)$/.exec(line.trim());
    if (m && !(m[1].toLowerCase() in fields)) fields[m[1].toLowerCase()] = m[2].trim();
  }
  return fields;
}

/** Seconds from a duration field ("4s", "4.2", "4.2 s"); NaN when absent. */
export function seconds(value) {
  const m = /^(\d+(?:\.\d+)?)\s*s?$/i.exec(String(value ?? '').trim());
  return m ? Number(m[1]) : NaN;
}

/** Every frame in a storyboard, in order: { number, name, id, src, duration, fields }. */
export function parseFrames(storyboard) {
  const out = [];
  const re = /^##\s+Frame\s+(\d+)\s*[—–-]?\s*(.*)$/gm;
  const heads = [...String(storyboard).matchAll(re)];
  heads.forEach((m, i) => {
    const start = m.index + m[0].length;
    const end = i + 1 < heads.length ? heads[i + 1].index : String(storyboard).length;
    const fields = blockFields(String(storyboard).slice(start, end).replace(/^##\s+(?!Frame)[\s\S]*$/m, ''));
    const src = fields.src ?? '';
    const id = /([^/]+)\.html$/.exec(src)?.[1] ?? '';
    out.push({ number: Number(m[1]), name: m[2].trim(), id, src, duration: seconds(fields.duration), fields });
  });
  return out;
}

/** The frames of the project at `root`; empty when there is no STORYBOARD.md. */
export function projectFrames(root) {
  const file = join(root, 'STORYBOARD.md');
  return existsSync(file) ? parseFrames(readFileSync(file, 'utf8')) : [];
}

/** The close is frame 8 (EX3-95). */
export const CLOSE_FRAME = 8;

/** The close: frame 8, always (EX3-95). Code builds it, never a worker, and its line (the call to
 *  action, cta-bank.js) is code's too, so a voiced frame 8 is still the close. */
export function isClose(f) {
  return Boolean(f) && f.number === CLOSE_FRAME;
}

/** Where a job names its call to action (job.ts assignCta): { line }. */
export const CTA_CHOICE = join('assets', 'close.json');

/** The project's call to action: its choice file's line, else the bank's pick seeded by the project's path. */
export function chosenCta(root) {
  try {
    const line = ctaLine(JSON.parse(readFileSync(join(root, CTA_CHOICE), 'utf8'))?.line);
    if (line) return line;
  } catch {
    // no choice on file: the seeded pick
  }
  return pickCta(root);
}

/** The close's scene module for call to action `line`: the kit's close.js with the line baked in. */
/** The close module; `from` is the ground of the frame before it, so the close's white comes up from it (close.js GROUND_RAMP). */
export const closeModule = (line, from = null) => [
  "// The close (EX3-95): the kit's, with this reel's call to action. Written by code; never edit.",
  "import { closeFrame } from '../kit/close.js';",
  '',
  from && from !== 'paper' ? `export default closeFrame(${JSON.stringify(line)}, { from: ${JSON.stringify(from)} });` : `export default closeFrame(${JSON.stringify(line)});`,
  '',
].join('\n');

/** Write the close's module and sound events for storyboard frame `f` of the project at `root`. */
export function writeClose(root, f, from = null) {
  const dir = join(root, 'assets', 'frames');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${f.id}.js`), closeModule(chosenCta(root), from));
  writeFileSync(join(dir, `${f.id}.events.json`), `${JSON.stringify(CLOSE_EVENTS, null, 1)}\n`);
}

/** The heading of the close's line in SCRIPT.md (script-format: `## Line N — label (Frame N)`). */
export const CLOSE_LINE_HEADING = `## Line ${CLOSE_FRAME} — Close (Frame ${CLOSE_FRAME})`;

/**
 * SCRIPT.md with frame 8's line set to call to action `line`, spoken (no emoji), in the same shape as
 * every other line: whatever frame 8 section was there is replaced, and the line goes after the last
 * frame's section (before any section that is not a frame's). Idempotent.
 */
export function scriptWithClose(script, line) {
  const lines = String(script ?? '').replace(/\s+$/, '').split(/\r?\n/);
  const frameOf = (l) => /^##\s+.*\(\s*frame\s+(\d+)\s*\)/i.exec(l)?.[1];
  const kept = [];
  let skipping = false;
  for (const l of lines) {
    if (/^#{1,2}\s/.test(l)) skipping = Number(frameOf(l)) === CLOSE_FRAME;
    if (!skipping) kept.push(l);
  }
  while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
  // after the last frame section: at the first non-frame `## ` heading that follows one
  let at = kept.length;
  let lastFrame = -1;
  kept.forEach((l, i) => {
    if (frameOf(l) !== undefined) lastFrame = i;
  });
  if (lastFrame >= 0) {
    const next = kept.findIndex((l, i) => i > lastFrame && /^#{1,2}\s/.test(l));
    if (next >= 0) at = next;
  }
  const before = kept.slice(0, at);
  while (before.length && !before[before.length - 1].trim()) before.pop();
  const after = kept.slice(at);
  const block = [CLOSE_LINE_HEADING, '', `    ${spokenCta(line)}`];
  return `${[...before, ...(before.length ? [''] : []), ...block, ...(after.length ? ['', ...after] : [])].join('\n')}\n`;
}

/** Put the project's call to action into its SCRIPT.md as frame 8's line (before the voice is made). */
export function writeCloseLine(root) {
  const file = join(root, 'SCRIPT.md');
  if (!existsSync(file)) return null;
  const line = chosenCta(root);
  const before = readFileSync(file, 'utf8');
  const next = scriptWithClose(before, line);
  if (next !== before) writeFileSync(file, next);
  return line;
}

/** The opener is frame 1 (EX3-102): the bank's opener, landing on the AI 101 card (hx-6). */
export const OPENER_FRAME = 1;
/** Frame 1's scene module under the opener: code writes it as the AI 101 card (openers/lesson.js). */
export const HOOK_ID = '01-hook';
/** The first line of a code-written frame-1 card (try.mjs skips the worker's hook contract on it). */
export const LESSON_MARK = '// Frame 1 AI 101 card (hx-6)';

/** Frame 1's scene module for opener `key`: the AI 101 card, written by code. */
export const lessonModule = (key) => [
  `${LESSON_MARK}: what the "${key}" opener lands on. Written by code; never edit.`,
  "import { lessonScene } from '../kit/openers/lesson.js';",
  '',
  `const card = lessonScene(${JSON.stringify(key)});`,
  'export const LESSON = true;',
  'export const hero = card.hero;',
  'export const shots = card.shots;',
  'export default card;',
  '',
].join('\n');

/** True when the project's 01-hook.js is code's AI 101 card (not a worker's hook). */
export function isLessonHook(root) {
  const file = join(root, 'assets', 'frames', `${HOOK_ID}.js`);
  return existsSync(file) && readFileSync(file, 'utf8').startsWith(LESSON_MARK);
}

/** The storyboard's `term:` (its front matter), or ''. */
export function storyboardTerm(root) {
  const file = join(root, 'STORYBOARD.md');
  if (!existsSync(file)) return '';
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(file, 'utf8'));
  return (/^term:\s*(.+)$/m.exec(fm?.[1] ?? '')?.[1] ?? '').trim().replace(/^["']|["']$/g, '');
}

/** True when frame 1 is the bank's (the job chose an opener: assets/opener.json). */
export const isBankOpener = (root, f) => Boolean(f) && f.number === OPENER_FRAME && Boolean(chosenOpener(root));

/**
 * Write frame 1's module (one call into the bank) and its sound events (none: the opener's stem
 * carries its sound) for storyboard frame `f`. Frame 1 is the whole hook before the voice (Lucas,
 * 2026-11-21): the opener shows the AI 101 card (01-hook.js) and lands on frame 2, which it imports
 * to uncover its first picture. Returns the opener's key, or null when the job chose none (frame 1 is
 * then the worker's own).
 */
export function writeOpener(root, f) {
  const key = chosenOpener(root);
  if (!key || !f?.id) return null;
  const dir = join(root, 'assets', 'frames');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${HOOK_ID}.js`), lessonModule(key));
  const next = projectFrames(root).find((x) => x.number === f.number + 1)?.id ?? null;
  const module = [
    `// Frame 1 (EX3-102): the bank's "${openerByKey(key).name}" opener: the AI 101 card (${HOOK_ID}.js), taken away onto frame 2${next ? ` (${next}.js)` : ''}.`,
    '// Written by code from assets/opener.json; never edit. Nobody builds frame 1.',
    `import * as hook from './${HOOK_ID}.js';`,
    ...(next ? [`import * as next from './${next}.js';`] : []),
    "import { openerFrame } from '../kit/openers/index.js';",
    '',
    `export default openerFrame(${JSON.stringify(key)}, { hook${next ? ', next' : ''}, term: ${JSON.stringify(storyboardTerm(root))} });`,
    '',
  ].join('\n');
  writeFileSync(join(dir, `${f.id}.js`), module);
  writeFileSync(join(dir, `${f.id}.events.json`), '[]\n');
  return key;
}

// ── The hand-off (Explainers 4.3): frame 3 is code's when the job chose a template ─────────────

/** Where a job names its hand-off (job.ts assignHandoff): { key, name, parts, sounds, hero }. */
export const HANDOFF_CHOICE = join('assets', 'handoff.json');

/** The project's hand-off choice, or null (a job from before 4.3: frame 3 is the worker's own). */
export function chosenHandoff(root) {
  const file = join(root, HANDOFF_CHOICE);
  if (!existsSync(file)) return null;
  try {
    const c = JSON.parse(readFileSync(file, 'utf8'));
    return handoffByKey(c?.key) ? c : null;
  } catch {
    return null;
  }
}

/** True when frame `f` is code's hand-off (frame 3, with a choice on file). */
export const isHandoff = (root, f) => Boolean(f) && f.number === HANDOFF_FRAME && Boolean(chosenHandoff(root));

/**
 * Write frame 3's module (one call into handoff.js with the frame's length, the term, the hero and
 * the mapped parts baked in) and its soft sound events. The length is the paced timing file's when
 * there is one, else the storyboard's. Returns the template's key, or null when the job chose none.
 */
export function writeHandoff(root, f) {
  const choice = chosenHandoff(root);
  if (!choice || !f?.id) return null;
  let duration = Number.isFinite(f.duration) && f.duration > 0 ? f.duration : 3.2;
  const timing = join(root, 'assets', 'timing', `${f.id}.json`);
  if (existsSync(timing)) {
    try {
      const d = Number(JSON.parse(readFileSync(timing, 'utf8'))?.duration);
      if (d > 0) duration = d;
    } catch {
      // the storyboard's length stands
    }
  }
  const ground = ['paper', 'stage'].includes(f.fields?.ground) ? f.fields.ground : 'paper';
  const parts = Array.isArray(choice.parts) ? choice.parts : [];
  const sounds = Array.isArray(choice.sounds) ? choice.sounds : [];
  const opts = { duration, term: storyboardTerm(root), hero: choice.hero ?? null, parts, ground };
  const dir = join(root, 'assets', 'frames');
  mkdirSync(dir, { recursive: true });
  // frame 4's module, when it is built: its first shot is frame 3's backdrop (a continuation, no jump)
  const nextF = projectFrames(root).find((x) => x.number === f.number + 1);
  const nextFile = nextF?.id && existsSync(join(dir, `${nextF.id}.js`)) ? `./${nextF.id}.js` : null;
  const module = [
    `// Frame 3 (Explainers 4.3): the hand-off, "${handoffByKey(choice.key).name}", over the reel's own world.`,
    '// Written by code from assets/handoff.json; never edit. Nobody builds frame 3.',
    "import * as world from '../world/world.js';",
    "import { handoffFrame } from '../kit/handoff.js';",
    ...(nextFile ? [`import next from ${JSON.stringify(nextFile)};`] : []),
    '',
    `export default handoffFrame(${JSON.stringify(choice.key)}, { world, ${nextFile ? 'next, ' : ''}...${JSON.stringify(opts)} });`,
    '',
  ].join('\n');
  writeFileSync(join(dir, `${f.id}.js`), module);
  writeFileSync(join(dir, `${f.id}.events.json`), `${JSON.stringify(handoffEvents(choice.key, { duration, sounds, parts: parts.length }), null, 1)}\n`);
  return choice.key;
}
