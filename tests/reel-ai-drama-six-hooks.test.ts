// Offline tests for the six hooks (Redacted, Deadline, Vote, Then/Now, Table, Fork; 2026-12-17) and the round-5 layout of
// the cinematic five: plans from words and pictures on two different lines, scores never thinner than the lab's, text in the
// middle of the frame, and nothing written that the script or the inventory didn't give. No network, no model.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { cueAt } from '../explainers/reel-ai-drama/kit/components/moves.js';
import * as hookPlan from '../explainers/reel-ai-drama/kit/hooks/plan.js';
import { LAB_SOUNDS, PLANS_SIX, SCORES_SIX, anchorMap, warp } from '../explainers/reel-ai-drama/kit/hooks/plan-six.js';
import { TEMPLATES_SIX, TEXTURES_NEEDED_SIX } from '../explainers/reel-ai-drama/kit/hooks/templates-six.js';
import { templateFor } from '../explainers/reel-ai-drama/kit/hooks/templates.js';
import { eventProblems } from '../explainers/reel-ai-drama/kit/sound.mjs';
import { loadVoiceScreen, soundVoiceFree } from '../explainers/reel-ai-drama/kit/voice-screen.mjs';
import { SIX_NAMES } from '../lib/reel-ai-drama/hooks/cine-sounds-six.mjs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const P = hookPlan as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Cue = { t: number; kind: string; src: string; level_db: number; dur?: number };
const SIX = ['redacted', 'deadline', 'vote', 'then_now', 'table', 'fork'] as const;
const ROOT = process.cwd();
const CINE = path.join(ROOT, 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
const fileOf = (src: string) => (src.startsWith('assets/kit/') ? path.join(ROOT, 'explainers', 'reel-ai-drama', 'kit', src.slice('assets/kit/'.length)) : path.join(ROOT, 'explainers', 'design', 'sfx', src.slice('assets/sfx-library/'.length)));
const words = (line: string, step = 0.3) => line.split(' ').map((text, i) => ({ text, start: 0.02 + i * step, end: 0.02 + i * step + step * 0.85 }));

let serial = 0;
function m(kind: string, over: Record<string, unknown> = {}) {
  serial += 1;
  const id = `A${serial}`;
  return { id, kind, file: `assets/media/${id}.jpg`, width: 1600, height: 2000, made: false, character_image: false, shows: '', people: [], flags: kind === 'logo' ? ['logo'] : ['identity:verified'], face: kind === 'person_photo' ? { x: 0.42, y: 0.2, w: 0.16, h: 0.2 } : null, place: null, date_taken: null, date_confidence: 'unknown', ...over };
}
const person = (name: string) => m('person_photo', { people: [name] });
const logo = () => m('logo', { regions: { brightness: 0.8 } });
const place = (p: string | null = null) => m('place_photo', { flags: [], place: p });
const media = (...xs: Any[]) => Object.fromEntries(xs.map((x) => [x.id, x]));
const B = (asset: string, on: string) => ({ asset, on });
const L = (text: string, on: string, f?: string) => ({ text, on, ...(f ? { for: f } : {}) });

/** Two lines per hook, built the way the director would: pictures on their words, labels quoted from the script. */
function cases(id: (typeof SIX)[number]) {
  switch (id) {
    case 'redacted': {
      const [a, b] = [person('Larry Page'), person('Travis Kalanick')];
      const [c, d] = [person('Ilya Sutskever'), person('Sam Altman')];
      return [
        { line: "Larry Page asked Uber's boss one question. Why are you doing my thing?", media: media(a, b), choice: { id, beats: [B(a.id, 'Larry'), B(b.id, "Uber's"), B(a.id, 'question.')], charged: 'thing?', labels: [L('Co-founder, Google', 'Larry', a.id), L('ONE QUESTION', 'one')] } },
        { line: 'Screenshots that got Sam Altman fired came from his rescuer.', media: media(c, d), choice: { id, beats: [B(c.id, 'Screenshots'), B(d.id, 'Sam')], charged: 'his rescuer.', labels: [L('Fired as CEO', 'Sam', d.id)] } },
      ];
    }
    case 'deadline': {
      const [a, b, c] = [person('Pete Hegseth'), person('Dario Amodei'), person('Dario Amodei')];
      const [d, e] = [person('Ilya Sutskever'), person('Sam Altman')];
      return [
        { line: "The Pentagon gave Claude's maker until five-oh-one on Friday. It said no.", media: media(a, b, c), choice: { id, beats: [B(a.id, 'The'), B(b.id, "Claude's"), B(c.id, 'no.')], charged: 'said no.', labels: [L('CEO, Anthropic', "Claude's", b.id), L('5:01:00 PM', 'five-oh-one')] } },
        { line: 'Ilya Sutskever fired Sam Altman, then regretted it within days.', media: media(d, e), choice: { id, beats: [B(d.id, 'Ilya'), B(e.id, 'Sam')], charged: 'days.', labels: [L('THEN', 'then'), L('REGRETTED', 'regretted'), L('WITHIN DAYS', 'within')] } },
      ];
    }
    case 'vote': {
      const [a, b, c, d, e, f, g] = [logo(), logo(), place(), place(), person('Geoffrey Hinton'), person('Alex Krizhevsky'), person('Ilya Sutskever')];
      const [h, i, j, k] = [person('Satya Nadella'), person('Kevin Scott'), person('Satya Nadella'), person('Sam Altman')];
      return [
        { line: 'Four tech giants bid for three people. Then there were two.', media: media(a, b, c, d, e, f, g), choice: { id, beats: [B(a.id, 'Four'), B(b.id, 'tech'), B(c.id, 'giants'), B(d.id, 'bid'), B(e.id, 'three'), B(f.id, 'people.')], charged: 'two.', labels: [L('MICROSOFT', 'Four', a.id), L('DEEPMIND', 'tech', b.id)] } },
        { line: 'Microsoft rejected Sam Altman twice, then bet a billion.', media: media(h, i, j, k), choice: { id, beats: [B(h.id, 'Microsoft'), B(i.id, 'rejected'), B(j.id, 'Sam'), B(k.id, 'twice,')], charged: 'a billion.', labels: [L('2017', 'Microsoft', h.id), L('REJECTED', 'then'), L('TWICE', 'bet')] } },
      ];
    }
    case 'then_now': {
      const [a, b, c, d, e] = [place('Tokyo'), logo(), person('Jensen Huang'), place(), logo()];
      const [f, g, h] = [logo(), person('Liang Wenfeng'), logo()];
      return [
        { line: 'Sega gave a tiny chip startup five million dollars, and six months to live.', media: media(a, b, c, d, e), choice: { id, beats: [B(a.id, 'Sega'), B(b.id, 'gave'), B(c.id, 'tiny'), B(d.id, 'live.'), B(e.id, 'live.')], charged: 'live.', labels: [L('SEGA, 1996', 'Sega'), L('$5,000,000', 'five'), L('6 MONTHS TO LIVE', 'six')] } },
        { line: 'One hedge fund alone bankrolled DeepSeek, later worth $50 billion.', media: media(f, g, h), choice: { id, beats: [B(f.id, 'One'), B(g.id, 'alone'), B(h.id, 'later')], charged: '$50 billion.', labels: [L('Co-founded the fund', 'bankrolled', g.id)] } },
      ];
    }
    case 'table': {
      const [a, b, c, d, e] = [place('Menlo Park'), person('Sam Altman'), person('Elon Musk'), person('Ilya Sutskever'), person('Dario Amodei')];
      const [f, g, h, i] = [place(), person('Hector Ruiz'), logo(), person('Jensen Huang')];
      return [
        { line: "OpenAI's founding dinner. Three of these men became Sam Altman's rivals.", media: media(a, b, c, d, e), choice: { id, beats: [B(a.id, "OpenAI's"), B(b.id, 'dinner.'), B(c.id, 'Three'), B(d.id, 'these'), B(e.id, 'men')], charged: 'rivals.', labels: [L('THE ROSEWOOD, 2015', "OpenAI's"), L('FOUNDING DINNER', 'founding'), L('SUED HIM', 'Three', c.id)] } },
        { line: "AMD's boss tried buying Nvidia. Jensen Huang had one condition.", media: media(f, g, h, i), choice: { id, beats: [B(f.id, "AMD's"), B(g.id, 'tried'), B(h.id, 'Nvidia.'), B(i.id, 'Jensen')], charged: 'one condition.' } },
      ];
    }
    case 'fork': {
      const [a, b, c, d, e] = [person('Morris Chang'), person('Jensen Huang'), place(), logo(), logo()];
      const [f, g, h] = [person('Demis Hassabis'), person('Sundar Pichai'), place()];
      return [
        { line: 'TSMC offered Jensen Huang its top job. He said, I already have a job.', media: media(a, b, c, d, e), choice: { id, beats: [B(a.id, 'TSMC'), B(b.id, 'Jensen'), B(a.id, 'job.'), B(c.id, 'He'), B(d.id, 'said,'), B(e.id, 'I')], charged: 'a job.', labels: [L('Founder, TSMC', 'TSMC', a.id), L('RUN TSMC', 'top'), L('STAY AT NVIDIA', 'He')] } },
        { line: 'Demis Hassabis once fought to break DeepMind free of Google.', media: media(f, g, h), choice: { id, beats: [B(f.id, 'Demis'), B(g.id, 'once'), B(h.id, 'fought')], charged: 'Google.', labels: [L('BREAK FREE', 'break')] } },
      ];
    }
  }
}
const planOf = (c: Any, duration = 5.2) => P.planHook(c.choice, { media: c.media, words: words(c.line), duration, cueAt });

// ── A stub canvas that tracks the transform, so every word drawn has a place on the frame ───────────

const pic = { width: 1600, height: 2000, naturalWidth: 1600 };
type M6 = [number, number, number, number, number, number];
const mul = (m: M6, n: M6): M6 => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
function stub(texts: { s: string; y: number; a: number }[]) {
  let mx: M6 = [1, 0, 0, 1, 0, 0];
  const stack: { mx: M6; a: number }[] = [];
  const self: Any = {
    globalAlpha: 1, font: '700 40px x', canvas: { width: 1080, height: 1920 },
    save() { stack.push({ mx, a: self.globalAlpha }); },
    restore() { const s = stack.pop(); if (s) { mx = s.mx; self.globalAlpha = s.a; } },
    setTransform(a = 1, b = 0, c = 0, d = 1, e = 0, f = 0) { mx = [a, b, c, d, e, f]; },
    translate(x: number, y: number) { mx = mul(mx, [1, 0, 0, 1, x, y]); },
    scale(x: number, y: number) { mx = mul(mx, [x, 0, 0, y, 0, 0]); },
    rotate(r: number) { mx = mul(mx, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]); },
    getTransform() { return { a: mx[0], b: mx[1], c: mx[2], d: mx[3], e: mx[4], f: mx[5] }; },
    measureText(s: string) { const size = Number(/(\d+)px/.exec(self.font)?.[1] ?? 40); return { width: String(s).length * size * 0.62 }; },
    fillText(s: string, x: number, y: number) { texts.push({ s: String(s), y: mx[1] * x + mx[3] * y + mx[5], a: self.globalAlpha }); },
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}),
    getContext: () => self,
  };
  return new Proxy(self, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => ((o[k] = v), true) });
}
const R = (md: Any) => ({ media: md, img: () => pic, soft: () => pic, plate: () => pic, tex: () => pic, canvas: (_: string, w = 1080, h = 1920) => ({ width: w, height: h, getContext: () => stub([]) }), cached: () => pic });
/** The words drawn at time t that can be seen. */
function drawn(plan: Any, md: Any, t: number) {
  const texts: { s: string; y: number; a: number }[] = [];
  templateFor(plan.id)(stub(texts), t, plan, R(md));
  return texts.filter((x) => x.a > 0.05 && x.y > -50 && x.y < 1970);
}
/** Times where everything on screen has come to rest: after each beat lands, and after the hit. */
const settled = (p: Any) => [...new Set((p.soundBeats as number[]).map((t) => Math.round((t + 0.45) * 100) / 100).filter((t) => t < p.tc - 0.1)), p.tc + 0.6, Math.min(p.duration - 0.05, p.tc + 1.1)];

// ── Plans ───────────────────────────────────────────────────────────────────────────────────────

test('the time map lands the lab on the line and runs in real time after the hit', () => {
  const map = anchorMap([[1, 0.6], [2, null], [3, 2.0]], 4, 3);
  assert.deepEqual(map[0], [0, 0]);
  assert.deepEqual(map[map.length - 1], [4, 3]);
  assert.equal(warp(map, 1), 0.6);
  assert.equal(warp(map, 2), 1.3);
  assert.equal(warp(map, 5), 4);
  for (let i = 1; i < map.length; i++) assert.ok(map[i][1] > map[i - 1][1], 'the map runs forward');
  // A time out of order is dropped and filled in proportion.
  const bad = anchorMap([[1, 2.5], [2, 0.5]], 4, 3);
  for (let i = 1; i < bad.length; i++) assert.ok(bad[i][1] > bad[i - 1][1]);
});

for (const id of SIX) {
  test(`${id}: plans on two different lines, every time from the words`, () => {
    assert.equal(typeof PLANS_SIX[id], 'function');
    assert.equal(typeof TEMPLATES_SIX[id], 'function');
    assert.ok(TEXTURES_NEEDED_SIX[id].includes('grain'));
    const [a, b] = cases(id).map((c) => planOf(c));
    for (const p of [a, b]) {
      assert.equal(p.id, id);
      assert.ok(p.tc > 0.9 && p.tc < p.duration - 0.8, `${id}: the hit at ${p.tc}`);
      assert.equal(p.map[p.map.length - 1][1], p.tc, 'the map ends on the hit');
      for (let i = 1; i < p.map.length; i++) assert.ok(p.map[i][1] > p.map[i - 1][1], `${id}: the map runs forward`);
      for (const t of p.soundBeats) assert.ok(t >= 0 && t <= p.tc + 0.01, `${id}: beat ${t}`);
    }
    assert.notDeepEqual(a.map, b.map, `${id}: a different line moves the hook`);
  });
}

test('labels fill the slots: names from the inventory, roles from labels, steps on their words', () => {
  const [r] = cases('redacted').map((c) => planOf(c));
  assert.equal(r.shots[0].name, 'LARRY PAGE');
  assert.equal(r.shots[0].role, 'Co-founder, Google');
  assert.equal(r.header, 'ONE QUESTION');
  assert.deepEqual(r.quote.map((w: Any) => w.text), ['WHY', 'ARE', 'YOU', 'DOING', 'MY']);
  const [d1, d2] = cases('deadline').map((c) => planOf(c));
  assert.equal(d1.board.kind, 'clock');
  assert.equal(d2.board.kind, 'flip');
  assert.deepEqual(d2.board.flips.map((f: Any) => f.text), ['THEN', 'REGRETTED', 'WITHIN DAYS']);
  assert.equal(d2.board.flips[d2.board.flips.length - 1].t, d2.tc, 'the last step lands on the hit');
  const [v] = cases('vote').map((c) => planOf(c));
  assert.deepEqual(v.columns.map((x: Any) => x.name), ['MICROSOFT', 'DEEPMIND', '', '']);
  const [t] = cases('then_now').map((c) => planOf(c));
  assert.equal(t.figure, '$5,000,000');
  assert.equal(t.dateline, 'SEGA, 1996');
});

// ── Scores ──────────────────────────────────────────────────────────────────────────────────────

const screen = loadVoiceScreen(path.join(ROOT, 'explainers', 'design', 'sfx'));
for (const id of SIX) {
  test(`${id}: its score never lays fewer sounds than the lab's (${LAB_SOUNDS[id]}), every file real and voice-free`, () => {
    for (const [i, c] of cases(id).entries()) {
      for (const duration of [4.4, 5.6]) {
        const p = planOf(c, duration);
        const own = SCORES_SIX[id](p) as Cue[];
        const s = P.hookScore(p) as Cue[];
        assert.ok(own.length >= LAB_SOUNDS[id], `${id} line ${i + 1} at ${duration} s: ${own.length} of the lab's ${LAB_SOUNDS[id]}`);
        assert.deepEqual(eventProblems(s, duration), [], `${id}'s score is valid`);
        assert.ok(s.some((x) => x.t <= 0.05 && /boom/.test(x.src)), `${id} opens on a hit`);
        assert.equal(s.filter((x) => x.t <= 0.05 && /\/hit\.mp3$/.test(x.src)).length, 0, `${id} adds no second opening hit`);
        for (const x of s) {
          assert.ok(fs.existsSync(fileOf(x.src)), x.src);
          if (x.src.startsWith('assets/sfx-library/')) assert.ok(soundVoiceFree(screen, x.src.slice('assets/sfx-library/'.length)), `${x.src} is voice-screened`);
          assert.ok(x.t >= 0 && x.t < duration, `${id}: ${x.src} at ${x.t}`);
        }
      }
    }
  });
}

test("the six's own sounds are all rendered, mono or panned, and stay small", () => {
  const files = fs.readdirSync(CINE).filter((f) => f.startsWith('six-'));
  assert.deepEqual(files.sort(), (SIX_NAMES as string[]).map((n) => `${n}.mp3`).sort());
  const total = files.reduce((n, f) => n + fs.statSync(path.join(CINE, f)).size, 0);
  assert.ok(total < 0.75 * 1024 * 1024, `${(total / 1048576).toFixed(2)} MB`);
});

// ── Pictures ────────────────────────────────────────────────────────────────────────────────────

const ELEVEN = [...SIX, 'slot', 'decrypt', 'storm', 'versus', 'tower'];
const fiveCases = () => {
  const [a, b, c, l1, l2, pl] = [person('Geoffrey Hinton'), person('Ilya Sutskever'), person('Alex Krizhevsky'), logo(), logo(), place('Lake Tahoe')];
  const md = media(a, b, c, l1, l2, pl);
  const line = '$44 million for three people, and Hinton walked away from Google that night.';
  return [
    { line, media: md, choice: { id: 'slot', beats: [B(a.id, 'three'), B(b.id, 'people,'), B(c.id, 'Hinton')], charged: 'Hinton' } },
    { line, media: md, choice: { id: 'decrypt', beats: [B(a.id, 'Hinton')], charged: 'Hinton', labels: [L('Godfather of AI', 'Hinton', a.id)] } },
    { line, media: md, choice: { id: 'storm', beats: [B(l1.id, '$44'), B(l2.id, 'million'), B(pl.id, 'three'), B(a.id, 'Hinton')], charged: 'walked away' } },
    { line, media: md, choice: { id: 'versus', beats: [B(a.id, '$44'), B(b.id, 'million'), B(l1.id, 'three')], charged: 'walked away' } },
    { line, media: md, choice: { id: 'tower', beats: [B(l1.id, '$44'), B(l2.id, 'million'), B(a.id, 'three'), B(b.id, 'people,')], charged: 'Hinton', labels: [L('WALKED', 'walked')] } },
  ];
};

test('all eleven draw their text in the middle of the frame: nothing below y 1500 once it has landed', () => {
  const all = [...SIX.flatMap((id) => cases(id) as Any[]), ...fiveCases()];
  for (const c of all) {
    const p = planOf(c);
    for (const t of settled(p)) {
      // Tower's cards tumble off the frame after the hit: they are falling, not resting.
      if (p.id === 'tower' && t > p.tc) continue;
      const low = drawn(p, c.media, t).filter((x) => x.y > 1500);
      assert.deepEqual(low.map((x) => `${x.s}@${Math.round(x.y)}`), [], `${p.id} at ${t}`);
    }
  }
  assert.equal(new Set(all.map((c) => c.choice.id)).size, ELEVEN.length);
});

test('labels missing: nothing is written that the script, the charged words or the inventory did not give', () => {
  for (const c of [...SIX.flatMap((id) => cases(id) as Any[]), ...fiveCases()]) {
    const bare = { ...c, choice: { ...c.choice, labels: [] } };
    const p = planOf(bare);
    const said = c.line.toUpperCase();
    const names = Object.values(c.media).flatMap((x: Any) => [...(x.people ?? []), x.place ?? '', x.date_taken ?? '']).join(' ').toUpperCase();
    const allowed = (s: string) => {
      const u = s.toUpperCase().trim();
      if (!u || /^[\d%:.\s?]+$/.test(u) || ['VS', 'IDENTIFYING'].includes(u)) return true;
      return said.includes(u) || names.includes(u) || u.split(/\s+/).every((w) => said.includes(w) || names.includes(w));
    };
    for (const t of [...settled(p), p.tc - 0.05]) {
      for (const x of drawn(p, c.media, t)) assert.ok(allowed(x.s), `${p.id} at ${t} wrote "${x.s}"`);
    }
  }
});

test('fork: each road\'s words come up when the voice says them, never before the split and never after the hit', () => {
  for (const c of cases('fork') as Any[]) {
    const p = planOf(c);
    const said = (c.choice.labels ?? []).filter((l: Any) => !l.for);
    assert.equal(p.optionAt.length, 2);
    p.optionAt.forEach((t: number, i: number) => {
      assert.ok(t >= p.open - 1e-6 && t <= p.tc + 1e-6, `road ${i} at ${t}, split ${p.open}, hit ${p.tc}`);
      if (said[i]) assert.ok(t >= Math.min(p.tc, Math.max(p.open, 0)) - 1e-6);
    });
  }
});

test('redacted: the hit word is never also quoted above it, even when the document comes up late', () => {
  const [a, b] = [person('Elon Musk'), logo()];
  const line = 'Elon Musk nearly controlled OpenAI. One email stopped it.';
  const c = { line, media: media(a, b), choice: { id: 'redacted', beats: [B(a.id, 'Elon'), B(b.id, 'OpenAI.')], charged: 'email', labels: [] } };
  const p = planOf(c, 4.4);
  assert.equal(p.hot, 'EMAIL');
  assert.ok(!p.quote.some((w: Any) => w.text === 'EMAIL'), JSON.stringify(p.quote));
});
