// The reel's energy layer on every frame (Explainers 5.0, iteration 6, Lucas 2026-12-17: the hook's
// dopamine at the hook's strength through the whole reel). Deterministic, no model.
//
// hook.js draws the layer around a frame's picture from the frame's runtime score
// (assets/frames/<id>.score.js); this writes that score for every frame, and the layer's own sounds
// (assets/frames/<id>.layer-events.json, which sound.mjs mixes with the frame's events):
//   - frame 2, the definition: the hook director's score (assets/frames/<id>.score.json, resolved by
//     hook-plan.mjs), when the job has one;
//   - every other frame: a score made from what the frame's builder already declared, so meaning
//     stays the builder's: each hit in its events file is a moment (an impact arrives, a pop pops,
//     a sting lights, a whoosh travels; hits closer than MIN_GAP keep the stronger), each shot
//     change is a camera moment (a wide shot pulls back, any other cuts in), and the frame's last
//     impact is its peak (without one, its last strongest hit after its first 40%), with a breath
//     when there is room, and a shake.
// Where on screen each moment happens comes from sync.mjs's motion measurement (motion.json
// `where`); word ticks come from the frame's paced words (assets/timing/<id>.json).
// The close (frame 8) is code's own card and keeps its own motion: no layer.
//
//   node assets/kit/layer.mjs      after sync.mjs, before mount.mjs and sound.mjs
//
// Prints JSON { written[], skipped[], errors[] }.

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { isClose, projectFrames } from './frames.mjs';
import { BREATH, CAMERA, CENTER, MIN_GAP, scoreModule, scoreSound } from './hook-plan.mjs';
import { MOTION_FILE } from './sync.mjs';

const r3 = (n) => Math.round(n * 1000) / 1000;
const snap = (t) => r3(Math.round(t * 30) / 30);

export const DIRECTOR_SCORE = (id) => join('assets', 'frames', `${id}.score.json`);
export const LAYER_EVENTS = (id) => join('assets', 'frames', `${id}.layer-events.json`);
export const RUNTIME_SCORE = (id) => join('assets', 'frames', `${id}.score.js`);

/** A builder hit's strength, and the technique its accent reads as. */
const RANK = { impact: 4, pop: 3, sting: 2, whoosh: 1 };
const AS = { impact: 'arrive', pop: 'pop', sting: 'light', whoosh: 'travel' };

/**
 * A frame's score from its own events and shots (every frame the director does not score).
 * `events`: the frame's events file; `shots`: its scene's shots ({ at, kind }); `dur`: its length.
 */
export function frameScore(events, shots, dur) {
  const picked = [];
  for (const e of [...(events ?? [])].filter((x) => RANK[x?.kind] && x.t >= 0 && x.t < dur - 0.1).sort((a, b) => a.t - b.t)) {
    const last = picked.at(-1);
    if (last && e.t - last.t < MIN_GAP) {
      if (RANK[e.kind] > RANK[last.kind]) picked[picked.length - 1] = e;
      continue;
    }
    picked.push(e);
  }
  const moments = picked.map((e) => ({ t: snap(e.t), techniques: [AS[e.kind]], peak: false, kind: e.kind }));
  for (const s of shots ?? []) {
    if (!(s?.at > 0.05 && s.at < dur - 0.1)) continue;
    const tech = s.kind === 'wide' ? 'pull_back' : 'cut_in';
    const near = moments.find((m) => Math.abs(m.t - s.at) < MIN_GAP);
    if (near) { if (!near.techniques.some((k) => CAMERA.has(k))) near.techniques.push(tech); }
    else moments.push({ t: snap(s.at), techniques: [tech], peak: false, kind: 'shot' });
  }
  moments.sort((a, b) => a.t - b.t);
  // the peak: the frame's last impact; without one, its last strongest hit after its first 40% (every frame pays off)
  const late = moments.filter((m) => RANK[m.kind] && m.t > dur * 0.4);
  const top = Math.max(0, ...late.map((m) => RANK[m.kind]));
  const peak = moments.filter((m) => m.kind === 'impact').at(-1) ?? late.filter((m) => RANK[m.kind] === top).at(-1) ?? null;
  if (peak) peak.peak = true;
  const before = peak ? moments.filter((m) => m.t < peak.t).at(-1) : null;
  const room = peak && peak.t >= BREATH + 0.05 && (!before || peak.t - BREATH - before.t >= MIN_GAP);
  return {
    v: 5,
    dur: r3(dur),
    idea: '',
    moments: moments.map(({ kind, ...m }) => m),
    peak: peak?.t ?? null,
    breath: room ? { from: r3(peak.t - BREATH), to: peak.t } : null,
    shake: Boolean(peak),
    why: '',
  };
}

/** Where a moment at `t` happens: the motion-weighted centre of the changes in the next 0.35 s. */
export function spotAt(m, t) {
  const fps = m?.fps ?? 30;
  let n = 0, sx = 0, sy = 0, sr = 0;
  for (let i = Math.max(1, Math.round(t * fps)); i <= Math.round((t + 0.35) * fps); i++) {
    const w = m?.where?.[i];
    const c = m?.curve?.[i] ?? 0;
    if (!w || c <= 0) continue;
    n += c; sx += w[0] * c; sy += w[1] * c; sr += w[2] * c;
  }
  if (n < 20) return { ...CENTER };
  return { x: Math.round(Math.max(140, Math.min(940, sx / n))), y: Math.round(Math.max(320, Math.min(1600, sy / n))), r: Math.round(Math.max(120, Math.min(420, (sr / n) * 1.4))) };
}

/** The layer's sounds as frame events sound.mjs takes (its kinds only; the hook sound is finish.ts's). */
export function layerEvents(sound) {
  return sound.events.filter((e) => e.kind !== 'hook').map((e) => (e.kind === 'swell' ? { t: e.t, kind: 'whoosh', what: 'reverse swell riser', gain: 0.7 } : e));
}

const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };

export async function writeLayer(root) {
  const written = [], skipped = [], errors = [];
  const motion = readJson(join(root, MOTION_FILE), { frames: {} }).frames ?? {};
  for (const f of projectFrames(root)) {
    if (!f.id || !(f.duration > 0) || !existsSync(join(root, 'assets', 'frames', `${f.id}.js`))) continue;
    if (isClose(f)) { skipped.push(f.id); rmSync(join(root, RUNTIME_SCORE(f.id)), { force: true }); continue; }
    try {
      const events = readJson(join(root, 'assets', 'frames', `${f.id}.events.json`), []);
      const words = readJson(join(root, 'assets', 'timing', `${f.id}.json`), {}).words ?? [];
      let S = readJson(join(root, DIRECTOR_SCORE(f.id)), null);
      if (!S) {
        const mod = await import(`${pathToFileURL(join(root, 'assets', 'frames', `${f.id}.js`)).href}?layer`);
        S = frameScore(events, mod.shots ?? mod.default?.shots ?? [], f.duration);
      }
      if (!S.moments.length) { skipped.push(f.id); continue; }
      const sound = scoreSound(S, { builder: events, words });
      const beats = sound.events.filter((e) => e.kind === 'tick').map((e) => e.t);
      const spots = S.moments.map((m) => spotAt(motion[f.id], m.t));
      writeFileSync(join(root, RUNTIME_SCORE(f.id)), scoreModule(S, spots, beats));
      writeFileSync(join(root, LAYER_EVENTS(f.id)), `${JSON.stringify(layerEvents(sound), null, 1)}\n`);
      written.push(f.id);
    } catch (e) {
      errors.push(`${f.id}: ${e?.message ?? e}`);
    }
  }
  return { written, skipped, errors };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  writeLayer(process.cwd()).then((result) => process.stdout.write(`${JSON.stringify(result)}\n`, () => process.exit(result.errors.length ? 1 : 0)));
}
