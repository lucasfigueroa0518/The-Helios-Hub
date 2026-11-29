// The narrated close (Lucas, 2026-11-28): a call to action from a seeded bank, put into SCRIPT.md
// as frame 8's line by code, voiced like any other line, and written on screen by the close.
// Offline: no model, no voice service.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { CTA_BANK, ctaLine, pickCta, spokenCta } from '../explainers/world-kit/cta-bank.js';
import { CLOSE } from '../explainers/world-kit/close-timing.js';
import { CLOSE_LINE_HEADING, CTA_CHOICE, chosenCta, closeModule, isClose, parseFrames, scriptWithClose, writeCloseLine } from '../explainers/world-kit/frames.mjs';
import { OPENER_LEAD, TAIL, pacedStoryboard, tightenVoices } from '../explainers/world-kit/pace.mjs';
import { lintStoryboard, parseScript } from '../explainers/lint/lint-storyboard.mjs';
import { assignCta } from '@/lib/explainers/render/job';
import { addTopics, getJobCta, jobSeq } from '@/lib/explainers/repository';

import { scratchExplainersDb } from './explainers-pglite';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'explainers-cta-'));
const SCRIPT = ['**Voice:** HeyGen', '', '## Line 2 — Definition (Frame 2)', '', '    A webhook is a message one app sends another.', '', '## Line 7 — Tie-together (Frame 7)', '', '    So your app hears the news the moment it happens.', ''].join('\n');

test('the bank is the four conversational lines, spoken as written (Lucas, 2026-11-29)', () => {
  assert.deepEqual(CTA_BANK, [
    'Keep learning in the caption',
    'Want to learn more? See the caption',
    'Want the full picture? Check the caption',
    'Use the prompt in the caption to keep learning',
  ]);
  assert.deepEqual(CTA_BANK.map(spokenCta), CTA_BANK);
  assert.equal(ctaLine('want the full picture? check the caption.'), 'Want the full picture? Check the caption', 'the spoken line is the bank line');
  assert.equal(ctaLine('Caption for more'), null, 'dropped');
  assert.equal(ctaLine('Follow for more'), null);
});

test('the pick takes the bank in turn by job seq, so reels side by side never share a line; other seeds hash', () => {
  const run = [10, 11, 12, 13, 14, 15, 16, 17].map((n) => pickCta(n));
  for (let i = 1; i < run.length; i++) assert.notEqual(run[i], run[i - 1], 'consecutive reels differ');
  assert.equal(new Set(run.slice(0, CTA_BANK.length)).size, CTA_BANK.length, 'every line comes round');
  assert.equal(pickCta(12), pickCta('12'), 'a seq as text is the same seq');
  assert.equal(pickCta('/some/project'), pickCta('/some/project'), 'a folder seed is stable');
  assert.ok(CTA_BANK.includes(pickCta('/some/project') as string));
});

test('frame 8 is the close, voiced or not: code builds it, never a worker', () => {
  const frames = parseFrames('## Frame 7 — Tie\n\n- duration: 8s\n- src: compositions/frames/07-tie.html\n\n## Frame 8 — Close\n\n- duration: 4s\n- src: compositions/frames/08-close.html\n- voiceover: "Keep learning in the caption"\n');
  assert.ok(isClose(frames[1]), 'a voiced frame 8 is still the close');
  assert.ok(isClose({ number: 8, fields: {} }));
  assert.ok(!isClose(frames[0]) && !isClose(null));
  assert.equal(closeModule('Keep learning in the caption').split('\n').at(-2), 'export default closeFrame("Keep learning in the caption");');
});

test('pacing a voiced close: its voice plus the hold, never shorter than the minimum', () => {
  const sb = '## Frame 7 — Tie\n\n- duration: 8s\n- hold: 0.15s\n- src: compositions/frames/07-tie.html\n\n## Frame 8 — Close\n\n- duration: 4s\n- src: compositions/frames/08-close.html\n';
  const short = pacedStoryboard(sb, [{ frame: 7, duration_s: 7 }, { frame: 8, duration_s: 2.5 }]);
  assert.deepEqual(short.paced[1], { frame: 8, voice: 2.5, hold: 1.5, duration: CLOSE.minDuration });
  const long = pacedStoryboard(sb, [{ frame: 7, duration_s: 7 }, { frame: 8, duration_s: 3.4 }]);
  assert.deepEqual(long.paced[1], { frame: 8, voice: 3.4, hold: CLOSE.hold, duration: 4.4 });
  assert.match(long.storyboard, /## Frame 8 — Close\n\n- duration: 4\.4s\n- voice_end: 3\.4s/);
  assert.equal(pacedStoryboard(long.storyboard, [{ frame: 7, duration_s: 7 }, { frame: 8, duration_s: 3.4 }]).storyboard, long.storyboard, 'idempotent');
});

test('SCRIPT.md gets the code-written line 8, in the same shape as every line, replacing any other', () => {
  const once = scriptWithClose(SCRIPT, 'Want to learn more? See the caption');
  assert.ok(once.includes(`${CLOSE_LINE_HEADING}\n\n    Want to learn more? See the caption\n`));
  assert.equal(parseScript(once).get(8), 'Want to learn more? See the caption', 'the lint and audio shape: an indented block under (Frame 8)');
  assert.equal(parseScript(once).get(7), 'So your app hears the news the moment it happens.', 'frame 7 untouched');
  assert.equal(scriptWithClose(once, 'Want to learn more? See the caption'), once, 'idempotent');
  const swapped = scriptWithClose(`${SCRIPT}\n## Line 8 — Close (Frame 8)\n\n    Follow us for more!\n\n## Notes\n\nnone\n`, 'Keep learning in the caption');
  assert.equal(parseScript(swapped).get(8), 'Keep learning in the caption');
  assert.doesNotMatch(swapped, /Follow us/);
  assert.ok(swapped.indexOf('(Frame 8)') < swapped.indexOf('## Notes'), 'the line sits with the frames, before other sections');
  // audio.mjs reads the same block: its parser, run on the written file, voices frame 8
  const root = tmp();
  fs.writeFileSync(path.join(root, 'SCRIPT.md'), SCRIPT);
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, CTA_CHOICE), JSON.stringify({ line: 'Keep learning in the caption' }));
  assert.equal(chosenCta(root), 'Keep learning in the caption');
  assert.equal(writeCloseLine(root), 'Keep learning in the caption');
  assert.equal(parseScript(fs.readFileSync(path.join(root, 'SCRIPT.md'), 'utf8')).get(8), 'Keep learning in the caption');
});

test('the lint accepts the bank\'s line on frame 8 and flags one written by hand', () => {
  const good = fs.readFileSync(path.join(process.cwd(), 'explainers', 'lint', 'fixtures', 'good', 'STORYBOARD.md'), 'utf8');
  const close = (vo: string) => good.replace('- src: compositions/frames/08-close.html', `- src: compositions/frames/08-close.html\n- voiceover: "${vo}"`);
  const rules = (sb: string) => (lintStoryboard({ storyboard: sb }).violations as { rule: string; frame: number | null }[]).filter((v) => v.frame === 8).map((v) => v.rule);
  assert.ok(!rules(good).includes('close_voiceover'));
  assert.ok(!rules(close('Keep learning in the caption')).includes('close_voiceover'));
  assert.ok(rules(close('Follow for more AI tips')).includes('close_voiceover'));
});

test('a job draws its line once: the next in turn by seq, recorded, written into SCRIPT.md, kept on resume', async () => {
  const { db } = await scratchExplainersDb();
  const [topic] = await addTopics(db, [{ title: 'What is a webhook?', origin: 'manual' }]);
  const newJob = async (status = 'ok') => {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO explainers.jobs (topic_id, status, trigger, mode, spend_cap_usd, orchestrator_model, frame_worker_model)
       VALUES ($1, $2, 'click', 'development', 8, 'm', 'm') RETURNING id`,
      [topic.id, status],
    );
    return rows[0].id;
  };
  const lines: string[] = [];
  for (let i = 0; i < CTA_BANK.length + 1; i++) {
    const id = await newJob();
    const ws = tmp();
    fs.writeFileSync(path.join(ws, 'SCRIPT.md'), SCRIPT);
    const line = await assignCta(db, id, ws);
    assert.equal(line, pickCta((await jobSeq(db, id))!));
    if (lines.length) assert.notEqual(line, lines.at(-1), 'never the same as the reel queued before');
    lines.push(line);
    assert.equal(await getJobCta(db, id), line);
    assert.equal(JSON.parse(fs.readFileSync(path.join(ws, CTA_CHOICE), 'utf8')).line, line);
    assert.equal(parseScript(fs.readFileSync(path.join(ws, 'SCRIPT.md'), 'utf8')).get(8), spokenCta(line));
    assert.equal(await assignCta(db, id, ws), line, 'a resume keeps it');
  }
  assert.equal(new Set(lines).size, CTA_BANK.length, 'every line came round');
});

test('the close\'s voice waits for the logo and AI 101: its line starts at voiceAt once paced', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'assets', 'voice'), { recursive: true });
  const wav = path.join(root, 'assets', 'voice', '08.wav');
  const parts = [['gap', 0.3], ['tone', 1.2], ['gap', 0.3]] as const;
  const inputs = parts.flatMap(([kind, d]) => ['-f', 'lavfi', '-t', String(d), '-i', kind === 'tone' ? 'sine=frequency=330:sample_rate=44100' : 'anullsrc=r=44100:cl=mono']);
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', `${parts.map((_, i) => `[${i}:a]aformat=channel_layouts=mono[a${i}]`).join(';')};${parts.map((_, i) => `[a${i}]`).join('')}concat=n=${parts.length}:v=0:a=1[o]`, '-map', '[o]', wav]).status, 0);
  const meta = { voices: [{ frame: 8, path: 'assets/voice/08.wav', duration_s: 1.8, words: [{ text: 'Caption', start: 0.3, end: 0.8 }, { text: 'more', start: 1.2, end: 1.5 }] }] };
  const result = tightenVoices(root, meta, { lead: 0 });
  assert.deepEqual(result.errors, []);
  const v = meta.voices[0] as { duration_s: number; words: { start: number }[]; lead_s?: number };
  assert.equal(v.lead_s, CLOSE.voiceAt);
  assert.ok(Math.abs(v.words[0].start - (CLOSE.voiceAt + OPENER_LEAD)) < 0.02, JSON.stringify(v.words[0]));
  assert.ok(Math.abs(v.duration_s - (CLOSE.voiceAt + OPENER_LEAD + 1.2 + TAIL)) < 0.03, String(v.duration_s));
});
