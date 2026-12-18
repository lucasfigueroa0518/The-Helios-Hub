// The scene hooks' recorded sounds (Lucas, 2026-12-18: "give each one its own sound design: ambient noise and specific
// sound effects that match what we're looking at… bring the viewer into the world of that hooked scene"). Each scene has a
// room bed (the place itself: the arena's air, the rain on the boardroom glass, the station hall, the server aisle) and real
// foley for what moves on screen (the bell, the gavel, the flaps, the coin, the stamp). They were generated for Helios with
// Higgsfield (Mirelo text-to-audio, 2026-12-18), every one passed the voice screen (no speech, singing or shouting; scores
// in ../../../../explainers/reel-ai-drama/kit/hooks/sfx/cine/recorded-screen.json), and they layer on top of each scene's
// own synthesized instruments (<id>.sounds.mjs): never fewer sounds.
//
// This prepares the downloads for the kit: one-shots start on their first transient (so a hit lands on its frame) and peak
// at -3 dBFS; beds are loudness-matched (-24 LUFS), faded at both ends so they loop, all mono 48 kHz at 48 kbps, written
// as `sc-<scene>-rec-<name>.mp3` beside the synthesized kit.
//
//   node lib/reel-ai-drama/hooks/scenes/recorded.mjs <dir of <scene>-<name>.mp3 downloads> [--scene <id>] [--force]

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DIR = path.join(HERE, '..', '..', '..', '..', 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
export const BED_LEN = 10;

/**
 * Every scene's recorded sounds live beside its code, in `<scene>.recorded.json`: name → { what, bed?, voice_exception? }.
 * `bed`: the place itself, 10 s, looped under the whole hook (the scene's mixer repeats it every BED_LEN - overlap).
 * `voice_exception`: a murmur or crowd Lucas asked for by name (2026-12-18: "in the board room background conversation, in
 * the boxing ring a bell and a crowd"), kept unintelligible (low-passed, no word can be made out); every other recorded
 * sound must pass the voice screen (recorded-screen.json).
 */
function load() {
  const out = {};
  for (const f of fs.readdirSync(HERE).filter((n) => n.endsWith('.recorded.json')).sort()) {
    const scene = f.replace(/\.recorded\.json$/, '');
    for (const [name, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(HERE, f), 'utf8')))) out[`${scene}-${name}`] = v;
  }
  return out;
}
export const ALL = load();
/** Every recorded sound, `<scene>-<name>` → what it is. */
export const RECORDED = Object.fromEntries(Object.entries(ALL).map(([k, v]) => [k, v.what]));
export const BEDS = new Set(Object.entries(ALL).filter(([, v]) => v.bed).map(([k]) => k));
/** The kit name of a recorded sound: `sc-<scene>-rec-<name>`. */
export const kitName = (key) => { const i = key.indexOf('-'); return `sc-${key.slice(0, i)}-rec-${key.slice(i + 1)}`; };
export const NAMES = Object.keys(RECORDED).map(kitName);
export const namesFor = (scene) => Object.keys(RECORDED).filter((k) => k.startsWith(`${scene}-`)).map(kitName);

/** A file's peak in dBFS (volumedetect reports on stderr); throws when it can't be read or the file is silent. */
function peakOf(file) {
  const err = String(spawnSync('ffmpeg', ['-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr);
  const peak = Number((/max_volume: (-?[\d.]+)/.exec(err) ?? [])[1]);
  if (!Number.isFinite(peak) || peak < -80) throw new Error(`could not measure ${file}: silent or unreadable`);
  return peak;
}

export function prepare(src, { force = false, scene = null } = {}) {
  fs.mkdirSync(DIR, { recursive: true });
  const done = [];
  for (const key of Object.keys(RECORDED)) {
    if (scene && !key.startsWith(`${scene}-`)) continue;
    const inp = path.join(src, `${key}.mp3`);
    const out = path.join(DIR, `${kitName(key)}.mp3`);
    if (!force && fs.existsSync(out)) continue;
    if (!fs.existsSync(inp)) throw new Error(`missing ${inp}`);
    const enc = ['-ac', '1', '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '48k', out];
    if (BEDS.has(key)) {
      // a murmur Lucas asked for stays a murmur: low-passed so no word can be made out
      const muffle = ALL[key].voice_exception ? 'lowpass=f=650,' : '';
      const af = `${muffle}loudnorm=I=-24:TP=-3:LRA=11,afade=t=in:d=0.4,afade=t=out:st=${BED_LEN - 0.4}:d=0.4`;
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', inp, '-t', String(BED_LEN), '-af', af, ...enc]);
    } else {
      // start on the first transient (30 dB under the take's own peak, so a quiet take trims too), then peak at -3 dBFS
      const tmp = `${out}.tmp.wav`;
      try {
        const top = peakOf(inp);
        const trimmed = `silenceremove=start_periods=1:start_threshold=${Math.round(top - 30)}dB:start_silence=0.005`;
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', inp, '-af', trimmed, '-ac', '1', '-ar', '48000', tmp]);
        const gain = -3 - peakOf(tmp);
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-af', `volume=${gain.toFixed(2)}dB`, ...enc]);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
    done.push(kitName(key));
  }
  return done;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const src = process.argv[2];
  const i = process.argv.indexOf('--scene');
  if (!src) { console.error('usage: recorded.mjs <download dir> [--scene <id>] [--force]'); process.exit(2); }
  console.log(prepare(path.resolve(src), { force: process.argv.includes('--force'), scene: i > 0 ? process.argv[i + 1] : null }).length, 'recorded sounds in', DIR);
}
