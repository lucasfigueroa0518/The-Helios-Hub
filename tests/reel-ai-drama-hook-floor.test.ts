// Offline tests for the mandatory auditory hook, the sound floor, the music fallback, the hook-line rules and the
// re-level decisions. No network, no model.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { auditoryHook, OPENING_HIT, TICKS } from '../explainers/reel-ai-drama/kit/hooks/plan.js';
import { cachedTracks, keepInCache, withRetries } from '../explainers/reel-ai-drama/kit/music.mjs';
import { SOUND_GAP_MAX, soundTimes, withSoundFloor } from '../explainers/reel-ai-drama/kit/sound.mjs';
import { identityUnconfirmed, oneChargedWord, showsConfirmed } from '../lib/reel-ai-drama/hooks/eligibility';
import { backupKeyFor, RELEVEL_BACKUP, relevelDecision } from '../lib/reel-ai-drama/relevel';
import { chargedTime, hookSwell } from '../lib/reel-ai-drama/render/sound-design';
import { leadIn } from '../lib/reel-ai-drama/writing/validate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const floor = withSoundFloor as unknown as (d: unknown, o: { cues?: unknown[]; cuts?: number[]; total: number }) => { designed: any; added: any[] };
type Cue = { t: number; kind: string; src?: string; level_db?: number; dur?: number };
const name = (c: Cue) => path.basename(String(c.src ?? ''), '.mp3');

// ── 3. The auditory hook ────────────────────────────────────────────────────

test('auditory hook: a hit at 0.00, then clicks rising in pitch beat by beat up to the charged word', () => {
  const out = auditoryHook({ id: 'lock_on', pulse: { beats: [0, 0.6, 1.1, 1.7, 2.4], charged: 1.7 } }) as Cue[];
  assert.equal(out[0]!.t, 0);
  assert.equal(name(out[0]!), OPENING_HIT.name);
  const ticks = out.slice(1);
  assert.deepEqual(ticks.map((c) => c.t), [0.6, 1.1, 1.7], 'a beat at 0 is the hit; nothing after the charged word');
  assert.deepEqual(ticks.map(name), TICKS.slice(0, 3), 'each beat a higher click');
  for (let i = 1; i < ticks.length; i++) assert.ok(ticks[i]!.level_db! >= ticks[i - 1]!.level_db!, 'the clicks build');
});

test('auditory hook: Burn opens on its own fire, never the low hit (Lucas verdict)', () => {
  const fresh = auditoryHook({ id: 'burn', pulse: { beats: [], charged: null } }) as Cue[];
  assert.deepEqual(fresh.map(name), ['fire']);
  assert.equal(fresh[0]!.t, 0);
  const already = auditoryHook({ id: 'burn', pulse: { beats: [], charged: null } }, [{ t: 0, kind: 'file', src: '/x/fire.mp3' }]) as Cue[];
  assert.equal(already.length, 0, 'a fire already at 0 is the opening');
});

// ── 4. The sound floor ──────────────────────────────────────────────────────

test('sound floor: a reel with nothing at 0.00 gets the opening hit', () => {
  const { designed, added } = floor(null, { cues: [], cuts: [], total: 2 });
  assert.equal(added[0].kind, 'hit');
  assert.equal(added[0].t, 0);
  assert.equal(designed.stingers[0].kind, 'hit');
});

test('sound floor: a hit, kick or fire file at 0 counts as the opening', () => {
  for (const f of ['hit', 'kick', 'fire']) {
    const { added } = floor(null, { cues: [{ t: 0, kind: 'file', src: `/s/${f}.mp3` }], cuts: [], total: 2 });
    assert.equal(added.length, 0, f);
  }
});

test(`sound floor: no stretch over ${SOUND_GAP_MAX} s without a sound; whooshes land on cuts`, () => {
  const cues = [{ t: 0, kind: 'file', src: '/s/hit.mp3' }, { t: 12, kind: 'file', src: '/s/hit.mp3' }];
  const { designed, added } = floor(null, { cues, cuts: [2.5, 7], total: 12 });
  assert.ok(added.every((s: Cue) => s.kind === 'whoosh'));
  assert.equal(added[0].t, 2.5, 'the cut inside the gap');
  const times = [0, ...soundTimes(cues, designed), 12].sort((a, b) => a - b);
  for (let i = 1; i < times.length; i++) assert.ok(times[i]! - times[i - 1]! <= SOUND_GAP_MAX + 0.001, `gap ${times[i - 1]}→${times[i]}`);
});

test('sound floor: a designed silence is left alone, and ambience does not count as sound', () => {
  const silent = { music: [], stingers: [{ t: 0, kind: 'hit', dur: 0 }, { t: 0.5, kind: 'silence', dur: 6 }], ambience: [], muffles: [] };
  assert.equal(floor(silent, { cues: [], cuts: [], total: 6.5 }).added.length, 0);
  const amb = floor(null, { cues: [{ t: 0, kind: 'file', src: '/s/hit.mp3' }, { t: 1, kind: 'ambience' }], cuts: [], total: 8 });
  assert.ok(amb.added.length >= 2, 'ambience alone leaves the gap open');
});

// ── 3/4. The swell on the charged word, and music that always runs ─────────

const clock = [{ number: 1, start: 0, duration: 4, words: [{ text: 'They', start: 0.1, end: 0.3 }, { text: 'lost', start: 0.4, end: 0.7 }, { text: 'billions', start: 0.8, end: 1.3 }] }] as never;

test('hook swell: one near the charged word snaps onto it', () => {
  const music = [{ t: 0, action: 'start' }, { t: 1.2, action: 'swell', dur: 0.8 }] as never[];
  const problems: string[] = [];
  hookSwell(music as never, { charged: 1.3, clock }, problems);
  assert.equal((music[1] as { t: number }).t, 1.3);
  assert.equal(problems.length, 0);
});

test('hook swell: code adds one when the score has none there, only while music plays', () => {
  const music = [{ t: 0, action: 'start' }] as never[];
  const problems: string[] = [];
  hookSwell(music as never, { charged: 1.3, clock }, problems);
  const swell = (music as { action: string; t: number; dur: number }[]).find((m) => m.action === 'swell')!;
  assert.equal(swell.t, 1.3);
  assert.ok(swell.dur >= 2 && swell.dur <= 3, 'a full rise (2–3 s) into the word');
  assert.match(problems[0]!, /charged word/);

  const dropped = [{ t: 0, action: 'start' }, { t: 0.5, action: 'drop' }] as never[];
  hookSwell(dropped as never, { charged: 1.3, clock }, []);
  assert.equal(dropped.length, 2, 'no swell into a drop');
});

test('chargedTime finds the charged word in frame 1', () => {
  const t = chargedTime(clock as never, { hook: { charged: 'billions' } } as never);
  assert.ok(t != null && t >= 0.8 && t <= 1.3, String(t));
});

test('music search retries before giving up', async () => {
  let n = 0;
  const got = await withRetries(async () => { if (++n < 3) throw new Error('502'); return 'ok'; }, { tries: 3, waitMs: [0], sleep: async () => {} });
  assert.equal(got, 'ok');
  n = 0;
  await assert.rejects(withRetries(async () => { n++; throw new Error('502'); }, { tries: 2, waitMs: [0], sleep: async () => {} }), /502/);
  assert.equal(n, 2);
});

test('music cache: chosen tracks are kept, trimmed to the limit, and served when the search fails', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-music-cache-'));
  const src = path.join(dir, 'src.mp3');
  fs.writeFileSync(src, 'x');
  const cache = path.join(dir, 'cache');
  for (const id of ['a', 'b', 'c']) keepInCache(cache, { id, duration: 60, audio_url: 'https://x' }, src, { max: 2 });
  const kept = cachedTracks(cache, { minDuration: 30 });
  assert.equal(kept.length, 2, 'trimmed to max');
  assert.ok(kept.every((t: { cached: boolean; audio_url: string }) => t.cached && fs.existsSync(t.audio_url)));
  assert.ok(!kept.some((t: { audio_url: string }) => t.audio_url.startsWith('http')), 'never the old url');
  assert.equal(cachedTracks(cache, { minDuration: 90 }).length, 0, 'too short for the reel');
  const recent = cachedTracks(cache, { recent: new Set([kept[0].id]) });
  assert.equal(recent.at(-1).id, kept[0].id, 'a recently used track goes last');
  assert.deepEqual(cachedTracks(path.join(dir, 'none')), []);
});

// ── 5. Hook-line rules and the photo fix ────────────────────────────────────

test('the charged word is one short concrete word; a figure keeps its unit', () => {
  assert.equal(oneChargedWord('changed everything'), 'everything');
  assert.equal(oneChargedWord('weeks later'), 'later');
  assert.equal(oneChargedWord('$34.5 billion in cash'), '$34.5 billion');
  assert.equal(oneChargedWord('fired'), 'fired');
  assert.equal(oneChargedWord('the whole company'), 'company');
});

test('lead-ins are flagged; a figure or stake up front is not', () => {
  assert.equal(leadIn('In 2012, three researchers walked into a casino.'), 'In 2012,');
  assert.equal(leadIn('Back in the summer of 2019, nobody had heard of it.'), 'Back in the summer of 2019,');
  assert.equal(leadIn('$44 billion, and he wanted out.'), null);
  assert.equal(leadIn('In 48 hours, OpenAI lost its CEO.'), null, 'a figure in the opener is the stake');
  assert.equal(leadIn('Sam Altman was fired on a Friday.'), null);
  assert.equal(leadIn(null), null);
});

test('a verified photo is not dropped for its caption hedge; a namesake always is', () => {
  const hedged = 'Ilya Sutskever on stage; captioned as Ilya Sutskever; not confirmed.';
  assert.equal(identityUnconfirmed({ shows: hedged }), true, 'no harvest check: unconfirmed');
  assert.equal(identityUnconfirmed({ shows: hedged, flags: ['identity:verified'] } as never), false, 'harvest checked the page');
  assert.equal(identityUnconfirmed({ shows: 'A different person who shares the name Ilya Sutskever.', flags: ['identity:verified'] } as never), true);
  assert.equal(showsConfirmed({ shows: hedged, flags: ['identity:verified'], people: [] } as never), 'Ilya Sutskever on stage; Ilya Sutskever.');
  assert.equal(showsConfirmed({ shows: hedged, flags: [], people: [] } as never), hedged, 'unverified text is left as it is');
});

// ── 6. Re-level ─────────────────────────────────────────────────────────────

test('re-level: posted and posting reels are never touched; done or level reels are skipped', () => {
  const base = { published: false, publishing: false, backupExists: false, lufs: -15 };
  assert.equal(relevelDecision(base, -13), 'relevel');
  assert.equal(relevelDecision({ ...base, published: true }, -13), 'skip:posted');
  assert.equal(relevelDecision({ ...base, publishing: true }, -13), 'skip:publishing');
  assert.equal(relevelDecision({ ...base, backupExists: true }, -13), 'skip:done');
  assert.equal(relevelDecision({ ...base, lufs: null }, -13), 'skip:unmeasured');
  assert.equal(relevelDecision({ ...base, lufs: -13.3 }, -13), 'skip:at-target');
  assert.equal(backupKeyFor('jobs/abc/video.mp4'), `jobs/abc/${RELEVEL_BACKUP}`);
  assert.equal(backupKeyFor('video.mp4'), RELEVEL_BACKUP);
});

test('sound floor: a gap whose middle is a silence fills around it and always ends', () => {
  const designed = { music: [], stingers: [{ t: 0, kind: 'hit', dur: 0 }, { t: 2, kind: 'silence', dur: 1.5 }], ambience: [], muffles: [] };
  const { added } = floor(designed, { cues: [], cuts: [], total: 12 });
  assert.ok(added.length > 0 && added.length < 10);
  assert.ok(added.every((s: Cue) => !(s.t > 2 && s.t < 3.5)), 'nothing inside the silence');
});
