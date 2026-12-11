/**
 * Risers in Reel AI Drama (Lucas, 2026-12-10): used way more, drawn from a shortlist he likes, the same riser at most
 * RISER_MAX_USES times in a reel and never twice in a row. Hard rules in code, applied after the sound designer answers. Pure.
 */

/**
 * The risers a reel may play, by library id. Empty = not chosen yet: the library's riser menu stands (kit/sound.mjs bank
 * risers plus the capped drop-in menu). Lucas picks the set; until then RISER_SHORTLIST_PROPOSED is only a proposal.
 */
/** Approved by Lucas 2026-12-10: all 12 proposed risers, plus 8 short ones (about 1-1.6 s) for quick builds. */
export const RISER_SHORTLIST: readonly string[] = [
  'pixabay/riser',
  'inbox/risers-sound-fx/cinematic-riser',
  'inbox/risers-sound-fx/cinematic-riser-fast',
  'inbox/risers-sound-fx/cinematic-slow-build-riser',
  'inbox/risers-sound-fx/low-cinematic-riser',
  'inbox/risers-sound-fx/straight-cinematic-riser',
  'inbox/risers-sound-fx/intense-short-riser',
  'inbox/risers-sound-fx/bass-riser',
  'inbox/risers-sound-fx/deep-sci-fi-riser',
  'inbox/risers-sound-fx/string-riser',
  'inbox/risers-sound-fx/reverse-riser',
  'inbox/ultimate-whooshes-sound-fx/whoosh-cinematic-tension',
  // Short builds, for tight gaps before a hit.
  'inbox/risers-sound-fx/short-fast-riser',
  'inbox/risers-sound-fx/short-fast-standard-riser',
  'inbox/risers-sound-fx/transition-riser',
  'inbox/risers-sound-fx/fast-deep-riser',
  'inbox/risers-sound-fx/subtle-riser',
  'inbox/risers-sound-fx/sweep-riser',
  'inbox/risers-sound-fx/deep-whoosh-riser',
  'inbox/risers-sound-fx/short-riser',
];

/** Proposed 2026-12-10 from the measured catalog (crest 1.6–4.4 s, cinematic, dark or tense); awaits Lucas's ear. */
export const RISER_SHORTLIST_PROPOSED: readonly string[] = [
  'pixabay/riser',
  'inbox/risers-sound-fx/cinematic-riser',
  'inbox/risers-sound-fx/cinematic-riser-fast',
  'inbox/risers-sound-fx/cinematic-slow-build-riser',
  'inbox/risers-sound-fx/low-cinematic-riser',
  'inbox/risers-sound-fx/straight-cinematic-riser',
  'inbox/risers-sound-fx/intense-short-riser',
  'inbox/risers-sound-fx/bass-riser',
  'inbox/risers-sound-fx/deep-sci-fi-riser',
  'inbox/risers-sound-fx/string-riser',
  'inbox/risers-sound-fx/reverse-riser',
  'inbox/ultimate-whooshes-sound-fx/whoosh-cinematic-tension',
];

/** The same riser plays at most this many times in one reel. */
export const RISER_MAX_USES = 2;
/** A riser code adds builds for this long at most, and never less than RISER_MIN_BUILD. */
export const RISER_AUTO_BUILD = 2.2;
export const RISER_MIN_BUILD = 1;
/** Code adds no riser into a hit this early: the opening belongs to the hook's own score. */
export const RISER_AUTO_FROM = 1.5;

type Entry = { id: string; land: number; about?: string };
type Cue = { t: number; kind: string; dur: number; id?: string | null; gain: number; why?: string; at?: unknown };

/** The riser menu with the shortlist applied: only listed ids the library holds, in the shortlist's order. */
export function shortlistRisers<E extends Entry>(menu: readonly E[], all: readonly E[], shortlist: readonly string[] = RISER_SHORTLIST): E[] {
  if (!shortlist.length) return [...menu];
  const byId = new Map([...all, ...menu].map((e) => [e.id, e]));
  return shortlist.map((id) => byId.get(id)).filter((e): e is E => Boolean(e));
}

/**
 * Adds a riser building into every hit and sub that has none, where there's room before it that no other riser uses. The
 * riser's id is left null for `ruleRisers` to choose. Mutates `stingers`; returns how many it added.
 */
export function riserIntoHits<C extends Cue>(stingers: C[], make: (hit: C, dur: number) => C): number {
  const heavy = stingers.filter((s) => (s.kind === 'hit' || s.kind === 'sub') && s.t >= RISER_AUTO_FROM);
  let added = 0;
  for (const h of heavy) {
    const risers = stingers.filter((s) => s.kind === 'riser');
    if (risers.some((r) => Math.abs(r.t - h.t) <= 0.15)) continue;
    // Room back to the last riser's landing (or the reel's start).
    const before = risers.filter((r) => r.t <= h.t).reduce((m, r) => Math.max(m, r.t), 0);
    const after = risers.filter((r) => r.t > h.t).reduce((m, r) => Math.min(m, r.t - r.dur), Infinity);
    if (after < h.t) continue;
    const dur = Math.round(Math.min(RISER_AUTO_BUILD, h.t - before - 0.1) * 1000) / 1000;
    if (dur < RISER_MIN_BUILD) continue;
    stingers.push(make(h, dur));
    added++;
  }
  stingers.sort((a, b) => a.t - b.t);
  return added;
}

/**
 * Every riser, in time order, takes a menu id that keeps the rules: used at most RISER_MAX_USES times, never the same as the
 * riser just before. A riser that already keeps them stays as chosen; one that breaks them (or has none) gets the least-used
 * riser that can build its length; with none, it's dropped. Returns the kept stingers; problems say what changed.
 */
export function ruleRisers<C extends Cue>(stingers: readonly C[], menu: readonly Entry[], problems: string[]): C[] {
  const uses = new Map<string, number>();
  let prev: string | null | undefined = null;
  const out: C[] = [];
  for (const s of [...stingers].sort((a, b) => a.t - b.t)) {
    if (s.kind !== 'riser') {
      out.push(s);
      continue;
    }
    const ok = (id: string | null | undefined) => id != null && menu.some((e) => e.id === id) && (uses.get(id) ?? 0) < RISER_MAX_USES && id !== prev;
    let id = s.id;
    let dur = s.dur;
    if (!ok(id)) {
      const alt = menu
        .filter((e) => ok(e.id) && Math.min(e.land || dur, dur) >= RISER_MIN_BUILD)
        .sort((a, b) => (uses.get(a.id) ?? 0) - (uses.get(b.id) ?? 0))[0];
      if (!alt) {
        problems.push(`riser at ${s.t}s: no riser left that keeps the rules (each at most ${RISER_MAX_USES}×, never twice in a row); dropped`);
        continue;
      }
      if (s.id) problems.push(`riser at ${s.t}s: ${s.id} would break the riser rules; ${alt.id} plays instead`);
      id = alt.id;
      dur = Math.round(Math.min(dur, alt.land || dur) * 1000) / 1000;
    }
    uses.set(id!, (uses.get(id!) ?? 0) + 1);
    prev = id;
    out.push({ ...s, id, dur });
  }
  return out;
}
