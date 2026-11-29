import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { unvoicedFrames } from '@/lib/explainers/render/build';

// 2026-11-28: a failed TTS line was omitted and frame 7 shipped silent with no captions.
const SCRIPT = [
  '**Voice:** HeyGen',
  '',
  '## Line 6 — Tiny real example (Frame 6)',
  '',
  '    Here is one real example.',
  '',
  '## Line 7 — Tie-together (Frame 7)',
  '',
  '    Like one brain, one model links them.',
  '',
  '## Line 8 — Close (Frame 8)',
  '',
  '    Caption for more',
  '',
].join('\n');

function project(voices: { frame: number; duration_s: number }[] | null): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-guard-'));
  fs.writeFileSync(path.join(dir, 'SCRIPT.md'), SCRIPT);
  if (voices) fs.writeFileSync(path.join(dir, 'audio_meta.json'), JSON.stringify({ voices }));
  return dir;
}

test('a script line with no voice is found, so the build fills it or stops', () => {
  assert.deepEqual(unvoicedFrames(project([{ frame: 6, duration_s: 9.7 }, { frame: 8, duration_s: 2.4 }])), [7]);
});

test('every line voiced: nothing missing', () => {
  assert.deepEqual(unvoicedFrames(project([6, 7, 8].map((frame) => ({ frame, duration_s: 3 })))), []);
});

test('a zero-length voice counts as missing, and no audio_meta.json means every line is missing', () => {
  assert.deepEqual(unvoicedFrames(project([{ frame: 6, duration_s: 0 }, { frame: 7, duration_s: 2 }, { frame: 8, duration_s: 2 }])), [6]);
  assert.deepEqual(unvoicedFrames(project(null)), [6, 7, 8]);
});

test('the voice engine retries a failed line, and the skill has a --missing-only mode that merges', () => {
  const engine = fs.readFileSync(path.join(process.cwd(), 'explainers/hyperframes-skills/media-use/audio/scripts/audio.mjs'), 'utf8');
  assert.match(engine, /const TTS_TRIES = 3;/);
  assert.match(engine, /for \(let attempt = 1; attempt <= TTS_TRIES && !ok; attempt\+\+\)/);
  const skill = fs.readFileSync(path.join(process.cwd(), 'explainers/hyperframes-skills/faceless-explainer/scripts/audio.mjs'), 'utf8');
  assert.match(skill, /argv\.includes\("--missing-only"\)/);
  const build = fs.readFileSync(path.join(process.cwd(), 'lib/explainers/render/build.ts'), 'utf8');
  assert.match(build, /'--missing-only'/);
  assert.match(build, /reason: 'voice missing'/);
});
