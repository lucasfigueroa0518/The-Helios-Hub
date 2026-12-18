// Every visual change has its own sound (Lucas, 2026-12-18: "I want every single visual change or hit or picture change to
// have some sort of small sound effect. Do not use the same one for all of them… use proper foley for all the visuals").
//
// A scene's plan lists every visual change it draws as `P.visual`: [{ t, what }] (a picture coming up, a word landing, a
// light switching, a camera move starting, a prop moving, the hit). Its score must start a sound within FOLEY_TOL of each,
// and the small sounds that answer neighbouring changes must differ. `uncovered` and `repeats` are the checks (each scene's
// test runs them); `rotor` hands out a palette's variants in turn so neighbours never repeat. Pure.

export const FOLEY_TOL = 0.05;
/** A room bed (looped under the whole hook): never counts as answering a visual change. Matches with or without `.mp3`. */
export const BED_RE = /-rec-(?:[a-z]+-)?(?:room|hall|bed|floor|arena|drone|rain|cinema|projector|murmur)(?:\.mp3)?$/;

/** The visual changes no sound answers: those with no sound event starting within `tol` seconds. */
export function uncovered(visual, events, tol = FOLEY_TOL, bedRe = BED_RE) {
  const starts = (events ?? []).filter((e) => !bedRe.test(String(e.src))).map((e) => e.t).sort((a, b) => a - b);
  return (visual ?? []).filter((v) => !starts.some((s) => Math.abs(s - v.t) <= tol));
}

/**
 * Neighbouring visual changes answered by the same file: for each change, the sounds starting within `tol` of it (beds
 * excluded: names matching `bedRe`); two changes in a row whose answers are the same set of files repeat.
 */
export function repeats(visual, events, { tol = FOLEY_TOL, bedRe = BED_RE } = {}) {
  const v = [...(visual ?? [])].sort((a, b) => a.t - b.t);
  const answer = (t) => [...new Set((events ?? []).filter((e) => Math.abs(e.t - t) <= tol && !bedRe.test(String(e.src))).map((e) => e.src))].sort().join('|');
  const out = [];
  for (let i = 1; i < v.length; i++) {
    const a = answer(v[i - 1].t);
    const b = answer(v[i].t);
    if (a && a === b) out.push({ a: v[i - 1], b: v[i], src: a });
  }
  return out;
}

/** A palette handed out in turn: rotor(['a','b','c'])() → 'a', then 'b', … never the same twice in a row (for 2+). */
export function rotor(names, start = 0) {
  let i = start;
  return () => names[i++ % names.length];
}
