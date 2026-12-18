// Courtroom's own instruments (scene hook, 2026-12-18): a wood-panelled court in session. All our own synthesis, tuned to C
// where pitched, written beside the cinematic kit (explainers/reel-ai-drama/kit/hooks/sfx/cine/) as `sc-courtroom-*`, mono
// 48 kbps, at native level. The room's real tone and the paper foley come from the voice-screened library by path.
//
//   node lib/reel-ai-drama/hooks/scenes/courtroom.sounds.mjs [--force]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SFX_DIR = path.join(HERE, '..', '..', '..', '..', 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
const SR = 48000;
const fade = (d, f = 0.25) => `afade=t=out:st=${Math.max(0, d - f).toFixed(3)}:d=${f}`;
const N = (name) => `sc-courtroom-${name}`;

/** The wall clock's ticks, alternating a little in pitch (tick, tock). */
const tick = (f) => `0.7*(random(1)-0.5)*exp(-t*420)+0.4*sin(2*PI*${f}*t)*exp(-t*90)+0.2*sin(2*PI*${f * 2.3}*t)*exp(-t*140)`;

/** name → [expression, seconds, filter]. */
export const COURTROOM_SFX = {
  // the court's air handling: a low rumble and the mains under it (a bed: repeats)
  [N('air')]: ['0.22*(random(2)-0.5)+0.07*sin(2*PI*65.41*t)+0.03*sin(2*PI*130.81*t)', 4, 'lowpass=f=420,highpass=f=35'],
  // the evidence monitor waking: a relay click, a soft thoom, the panel's faint whine
  [N('screen')]: ['0.6*(random(3)-0.5)*exp(-t*350)+0.45*sin(2*PI*2200*t)*exp(-t*150)+0.6*sin(2*PI*(58*t+20*t*t))*min(1,t/0.01)*exp(-t*7)+0.03*sin(2*PI*7900*t)*exp(-t*4)', 0.7, 'lowpass=f=9000'],
  // an exhibit sticker slapped on: a short flat paper smack
  [N('sticker')]: ['0.9*(random(4)-0.5)*exp(-t*120)+0.3*sin(2*PI*(420*t))*exp(-t*60)', 0.2, 'bandpass=f=1600:width_type=h:w=2200'],
  // the gavel: a hard maple strike on its block, wood modes ringing short, then the room answering
  [N('gavel')]: ['1.0*(random(5)-0.5)*exp(-t*260)+0.55*sin(2*PI*196*t)*exp(-t*28)+0.45*sin(2*PI*523.25*t)*exp(-t*40)+0.32*sin(2*PI*911*t)*exp(-t*55)+0.2*sin(2*PI*1490*t)*exp(-t*70)+0.5*sin(2*PI*(90*t-25*t*t))*exp(-t*18)', 0.9, 'lowpass=f=7000,aecho=0.8:0.55:61|113|187:0.35|0.25|0.18'],
  // the room's long tail after the gavel
  [N('tail')]: ['4*(random(6)-0.5)*min(1,t/0.01)*exp(-t*2.8)', 1.6, `bandpass=f=500:width_type=h:w=700,${fade(1.6, 0.4)}`],
  // the wall clock: tick and tock
  [N('tick')]: [tick(2093), 0.12, 'highpass=f=400'],
  [N('tock')]: [tick(1568), 0.12, 'highpass=f=400'],
  // an oak bench creaking as the camera moves
  [N('creak')]: ['4*(random(7)-0.5)*lt(mod(t*38+3*sin(2*PI*2*t),1),0.25)*sin(PI*t/0.5)', 0.5, 'bandpass=f=900:width_type=h:w=700'],
  // a heartbeat under the build: lub, dub
  [N('heart')]: ['0.9*sin(2*PI*(55*t-15*t*t))*exp(-t*16)+0.7*gte(t,0.16)*sin(2*PI*(62*(t-0.16)-15*(t-0.16)*(t-0.16)))*exp(-(t-0.16)*18)', 0.6, 'lowpass=f=300'],
};
export const COURTROOM_SFX_NAMES = Object.keys(COURTROOM_SFX);

export function renderCourtroomSfx({ force = false } = {}) {
  fs.mkdirSync(SFX_DIR, { recursive: true });
  for (const [name, [expr, d, post]] of Object.entries(COURTROOM_SFX)) {
    const out = path.join(SFX_DIR, `${name}.mp3`);
    if (!force && fs.existsSync(out)) continue;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=exprs='${expr}':s=${SR}:d=${d}`, ...(post ? ['-af', post] : []), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', out]);
  }
  return COURTROOM_SFX_NAMES;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(renderCourtroomSfx({ force: process.argv.includes('--force') }).length, 'sounds in', SFX_DIR);
