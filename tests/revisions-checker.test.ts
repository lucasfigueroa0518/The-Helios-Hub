import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import type { AgentClient, AgentRequest } from '../lib/revisions/agent';
import { CHECK_INSTRUCTION, CHECK_MAX_IMAGES, parseVerdict, recipeDiff, runChecker, type CheckInput } from '../lib/revisions/checker';
import { atMsOf, stillsOf } from '../lib/revisions/stills';

const usage = { input_tokens: 10, output_tokens: 5 };
const img = async (): Promise<Anthropic.ImageBlockParam> => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } });

function stub(reply: string) {
  const reqs: AgentRequest[] = [];
  const client: AgentClient = async (req) => {
    reqs.push(req);
    return { content: [{ type: 'text', text: reply }], stop_reason: 'end_turn', usage };
  };
  return { client, reqs };
}
const input = (o: Partial<CheckInput> = {}): CheckInput => ({ request: 'Fix the caption', attachments: [], before: [], after: [], diff: ['caption: "a" → "b"'], follows: [], excused: [], notes: [], ...o });
const blocks = (r: AgentRequest) => (r.messages[0]!.content as Anthropic.ContentBlockParam[]);
const textOf = (r: AgentRequest) => blocks(r).filter((b): b is Anthropic.TextBlockParam => b.type === 'text').map((b) => b.text).join('\n');

test('parseVerdict reads the JSON, also in a fence', () => {
  const v = parseVerdict('{"done":["caption"],"misses":[],"unasked":[]}');
  assert.deepEqual(v, { done: ['caption'], misses: [], unasked: [], pass: true });
  const f = parseVerdict('```json\n{"done":[],"misses":["slide 2"],"unasked":["new logo"]}\n```');
  assert.deepEqual(f.misses, ['slide 2']);
  assert.equal(f.pass, false);
});

test('an unreadable reply is a miss', () => {
  const v = parseVerdict('looks fine to me');
  assert.deepEqual(v.misses, ['the check could not be read']);
  assert.equal(v.pass, false);
});

test('recipeDiff lists a changed headline and an added slide, and skips unchanged fields', () => {
  const a = { caption: 'same', slides: [{ headline: 'A' }, { headline: 'B' }, { headline: 'Old' }, { headline: 'C' }] };
  const b = { caption: 'same', slides: [{ headline: 'A' }, { headline: 'B' }, { headline: 'Old' }, { headline: 'New' }, { headline: 'Extra' }] };
  const d = recipeDiff(a, b);
  assert.ok(d.includes('slides/3/headline: "C" → "New"'));
  assert.ok(d.some((l) => l.startsWith('slides/4') && l.includes('Extra')));
  assert.ok(!d.some((l) => l.startsWith('caption')));
  assert.equal(recipeDiff({ x: 1 }, { x: 1 }).length, 0);
  assert.ok(recipeDiff({ t: 'a'.repeat(500) }, { t: 'b' })[0]!.length < 300);
  assert.equal(recipeDiff({ a: 1, b: 1, c: 1 }, { a: 2, b: 2, c: 2 }, 2).length, 2);
});

test('caption-only change passes on the diff with no images', async () => {
  const s = stub('{"done":["caption"],"misses":[],"unasked":[]}');
  const r = await runChecker(s.client, async () => null, input());
  assert.equal(r.verdict.pass, true);
  assert.deepEqual(r.usage, usage);
  assert.ok(blocks(s.reqs[0]!).every((b) => b.type === 'text'));
  assert.equal('tools' in s.reqs[0]!, false);
  assert.ok(textOf(s.reqs[0]!).includes('caption: "a" → "b"'));
  assert.equal(s.reqs[0]!.system[0]!.text, CHECK_INSTRUCTION);
  assert.equal(s.reqs[0]!.max_tokens, 1200);
  assert.ok(!JSON.stringify(s.reqs[0]).includes('cache_control'));
});

test('missing before images still checks', async () => {
  const s = stub('{"done":["x"],"misses":[],"unasked":[]}');
  const r = await runChecker(s.client, img, input({ before: [], after: ['a.png'], notes: ['no before images'] }));
  assert.ok(textOf(s.reqs[0]!).includes('no before images'));
  assert.equal(r.verdict.pass, true);
});

test('follows and excused are passed as expected', async () => {
  const s = stub('{"done":[],"misses":[],"unasked":[]}');
  await runChecker(s.client, async () => null, input({ follows: [{ element: 'slide-2', what: 'words', why: 'repeats the old name' }], excused: ['logo moved by the template'] }));
  const t = textOf(s.reqs[0]!);
  assert.ok(t.includes('slide-2') && t.includes('repeats the old name'));
  assert.ok(t.includes('logo moved by the template'));
});

test('images are capped at 40, before and after split evenly', async () => {
  const s = stub('{"done":[],"misses":[],"unasked":[]}');
  const many = Array.from({ length: 60 }, (_, i) => `f${i}.png`);
  await runChecker(s.client, img, input({ before: many, after: many }));
  const images = blocks(s.reqs[0]!).filter((b) => b.type === 'image').length;
  assert.equal(images, CHECK_MAX_IMAGES);
  const t = textOf(s.reqs[0]!);
  assert.equal((t.match(/Before image/g) ?? []).length, 20);
  assert.equal((t.match(/After image/g) ?? []).length, 20);
});

/** A real 1×1 PNG: stillsOf passes on only files whose bytes are a picture (lib/revisions/image-bytes.ts). */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('stillsOf passes images through, skips missing files, and grabs mp4 frames', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stills-'));
  const png = path.join(dir, 'a.png');
  const mp4 = path.join(dir, 'v.mp4');
  fs.writeFileSync(png, PNG);
  fs.writeFileSync(mp4, 'x');
  const grabbed: number[] = [];
  const grab = (_v: string, ms: number, out: string) => (grabbed.push(ms), fs.writeFileSync(out, PNG), true);
  const out = await stillsOf([png, path.join(dir, 'gone.png'), path.join(dir, 'gone.mp4'), mp4], [500, 2500], grab);
  assert.equal(out[0], png);
  assert.equal(out.length, 3);
  assert.deepEqual(grabbed, [500, 2500]);
  grabbed.length = 0;
  await stillsOf([mp4], undefined, grab);
  assert.deepEqual(grabbed, [1000]);
  assert.deepEqual(await stillsOf([mp4], [100], () => false), []);
});

test('JSON without all three lists is unreadable, not a pass', () => {
  for (const t of ['{}', '{"foo":1}', '{"misses":"x"}', '{"done":[],"misses":["a"]}']) {
    const v = parseVerdict(t);
    assert.equal(v.pass, false, t);
    assert.deepEqual(v.misses, ['the check could not be read'], t);
  }
});

test('runChecker never throws: a failing client or image read is a miss with zero usage', async () => {
  const boom: AgentClient = async () => { throw new Error('network down'); };
  const r = await runChecker(boom, async () => null, input());
  assert.equal(r.verdict.pass, false);
  assert.match(r.verdict.misses[0]!, /could not run: network down/);
  assert.equal(r.usage.input_tokens + r.usage.output_tokens, 0);
  const s = stub('{"done":[],"misses":[],"unasked":[]}');
  const r2 = await runChecker(s.client, async () => { throw new Error('bad file'); }, input({ after: ['a.png'] }));
  assert.equal(r2.verdict.pass, false);
  assert.match(r2.verdict.misses[0]!, /bad file/);
});

test('stillsOf fetches a file not on this disk (a storage key or link) before reading it; a failed fetch is skipped', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stills-fetch-'));
  const asked: string[] = [];
  const fetch = async (f: string) => {
    asked.push(f);
    if (f.includes('gone')) return null;
    const out = path.join(dir, path.basename(f.split('?')[0]!));
    fs.writeFileSync(out, PNG);
    return out;
  };
  const grabbed: number[] = [];
  const grab = (_v: string, ms: number, out: string) => (grabbed.push(ms), fs.writeFileSync(out, PNG), true);
  const out = await stillsOf(['carousels/p1/slide-1.png', 'https://x.test/jobs/v.mp4?token=t', 'carousels/gone.png'], [3200], grab, fetch);
  assert.deepEqual(asked, ['carousels/p1/slide-1.png', 'https://x.test/jobs/v.mp4?token=t', 'carousels/gone.png']);
  assert.equal(out.length, 2);
  assert.equal(out[0], path.join(dir, 'slide-1.png'));
  assert.deepEqual(grabbed, [3200], 'a fetched video gives its stills');
  assert.deepEqual(await stillsOf(['carousels/p1/slide-1.png'], undefined, grab), [], 'no fetcher: only local files');
});

test("atMsOf: touched scenes' start times where the clock knows them, else the named moments, else none", () => {
  const recipe = { clock: { scenes: [{ id: '01', start_ms: 0 }, { id: '02', start_ms: 3000 }] } };
  assert.deepEqual(atMsOf(['scene:02', 'caption'], recipe, [50]), [3200]);
  assert.deepEqual(atMsOf(['scene:09'], recipe, [50, 50]), [50]);
  assert.deepEqual(atMsOf(['slide-1'], { slides: [] }), []);
});

/* ── Final-review fixes (2026-12-14) ── */

test('C2: redrawn frames go as labelled before/after pairs; the instruction says frames not shown were not redrawn', async () => {
  const s = stub('{"done":["slide-3"],"misses":[],"unasked":[]}');
  await runChecker(s.client, img, input({ frames: [{ id: 'slide-3', before: '/b3.png', after: '/a3.png' }, { id: 'slide-11', before: null, after: '/a11.png' }] }));
  const b = blocks(s.reqs[0]!);
  const labels = b.filter((x): x is Anthropic.TextBlockParam => x.type === 'text').map((x) => x.text);
  assert.deepEqual(labels.slice(1), ['slide-3 before:', 'slide-3 after:', 'slide-11 before: (none: this frame is new or its old picture could not be had)', 'slide-11 after:']);
  assert.equal(b.filter((x) => x.type === 'image').length, 3);
  assert.match(CHECK_INSTRUCTION, /Frames not shown were not redrawn and are unchanged: never count them as removed or missing/);
});

test('I3: stillsOf reports the temp files it made (fetched and grabbed), never a file already on disk', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stills-temps-'));
  const local = path.join(dir, 'local.png');
  fs.writeFileSync(local, PNG);
  const fetch = async (f: string) => {
    const out = path.join(dir, `fetched-${path.basename(f)}`);
    fs.writeFileSync(out, PNG);
    return out;
  };
  const grab = (_v: string, _ms: number, out: string) => (fs.writeFileSync(out, PNG), true);
  const temps: string[] = [];
  const out = await stillsOf([local, 'key/remote.png', 'key/clip.mp4'], [500], grab, fetch, temps);
  assert.equal(out.length, 3);
  assert.ok(!temps.includes(local));
  assert.ok(temps.includes(path.join(dir, 'fetched-remote.png')));
  assert.ok(temps.includes(path.join(dir, 'fetched-clip.mp4')));
  assert.equal(temps.length, 3, 'two downloads and one grabbed still');
  for (const t of temps) fs.rmSync(t, { force: true });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('I3: a download streams to a temp file (no arrayBuffer), and a failed one leaves nothing', async () => {
  const { downloadTo } = await import('../lib/revisions/fetch-file-live');
  const body = 'stream-bytes'.repeat(1000);
  const okFetch = (async () => ({ ok: true, body: new Response(body).body, arrayBuffer: () => { throw new Error('buffered whole'); } })) as unknown as typeof fetch;
  const out = await downloadTo('https://x.test/a/clip.mp4?token=t', 'a/clip.mp4', okFetch);
  assert.ok(out && out.endsWith('.mp4'));
  assert.equal(fs.readFileSync(out!, 'utf8'), body);
  fs.rmSync(out!, { force: true });
  const before = new Set(fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('check-before-')));
  const broken = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('part')); c.error(new Error('cut')); } });
  const badFetch = (async () => ({ ok: true, body: broken })) as unknown as typeof fetch;
  assert.equal(await downloadTo('https://x.test/a/b.png', 'a/b.png', badFetch), null);
  const left = fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('check-before-') && !before.has(f));
  assert.deepEqual(left, []);
});

test('the checker is told a theme change across the post covers the template accents that come with it', async () => {
  assert.match(CHECK_INSTRUCTION, /What the asked change brings with it is part of it, never "unasked"/);
  assert.match(CHECK_INSTRUCTION, /theme, backdrop or color change brings the template's own styling for that color: text, label and date colors, icons, dots, arrows, links, accent words, the logo's ring and glow/);
  const s = stub('{"done":["white theme"],"misses":[],"unasked":[]}');
  await runChecker(s.client, async () => null, input({ request: 'white theme across the post' }));
  assert.ok(s.reqs[0]!.system[0]!.text.includes("the logo's ring and glow"));
});

test('the checker instruction: photo and frame follow-ons pass, taste is not judged, damage and misses still fail (revisions 22779ea3, 8b2c76e6)', () => {
  // A new photo brings its crop, framing, credit and its copy on the cover; a frame count change brings the counters.
  assert.match(CHECK_INSTRUCTION, /A new photo brings its crop, framing and credit, and its copy wherever the post shows that photo/);
  assert.match(CHECK_INSTRUCTION, /A frame added or taken away brings the counters and counts that follow it/);
  assert.match(CHECK_INSTRUCTION, /not taste: whether a color or photo suits the post is not yours to call/);
  assert.match(CHECK_INSTRUCTION, /Data in the diff that does not show on the post \(logs, stored copies of the same picture, ids\) is never "unasked"/);
  // Real damage still fails, even inside the asked change.
  const broken = /Still list under "unasked" what is broken, even inside the asked change: (.*)/.exec(CHECK_INSTRUCTION)?.[1] ?? '';
  for (const k of ['a blank or broken frame', 'a lost logo or lost words', "counters or counts that don't match the frames", 'copy rewritten or a layout rebuilt that the ask did not need', 'a frame removed or added that nobody asked for']) {
    assert.ok(broken.includes(k), k);
  }
  // A part asked for and not made is still a miss.
  assert.match(CHECK_INSTRUCTION, /each part that was not made in "misses"/);
  assert.ok(CHECK_INSTRUCTION.length < 2600, `keep it short: ${CHECK_INSTRUCTION.length}`);
});

test('a broken frame inside the asked theme still fails the check; follow-ons alone pass', async () => {
  const theme = [{ element: 'e1', what: 'look' as const, why: "the template's styling for the white backdrop on frame 6 (closer) (the date line, small labels and icons in green)" }];
  const ok = await runChecker(stub('{"done":["white theme"],"misses":[],"unasked":[]}').client, async () => null, input({ request: 'white theme', follows: theme }));
  assert.equal(ok.verdict.pass, true);
  const s = stub('{"done":["white theme"],"misses":[],"unasked":["frame 6 is blank"]}');
  const bad = await runChecker(s.client, async () => null, input({ request: 'white theme', follows: theme }));
  assert.equal(bad.verdict.pass, false);
  assert.ok(textOf(s.reqs[0]!).includes('on frame 6 (closer)'));
  const miss = await runChecker(stub('{"done":["white theme"],"misses":["new photo of the CEO"],"unasked":[]}').client, async () => null, input({ request: 'white theme and a new photo' }));
  assert.equal(miss.verdict.pass, false);
});
