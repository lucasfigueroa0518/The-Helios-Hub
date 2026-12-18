// Departures' own instruments (scene hook, 2026-12-18): our own synthesis, tuned to C, written beside the cinematic kit
// (explainers/reel-ai-drama/kit/hooks/sfx/cine/) as `sc-departures-*`, at their native level so a score's level is its gain.
// Mono at 48 kbps, as the plates pair. The hall bed is 4 s and repeats.
//
//   node lib/reel-ai-drama/hooks/scenes/departures.sounds.mjs [--force]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DIR = path.join(HERE, '..', '..', '..', '..', 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
const SR = 48000;
const fade = (d, f = 0.25) => `afade=t=out:st=${Math.max(0, d - f).toFixed(3)}:d=${f}`;
const HALL = 'aecho=0.8:0.6:70|160|290:0.35|0.22|0.12';
const bell = (f, at, k = 1) => `gte(t,${at})*${k}*(0.32*sin(2*PI*${f}*(t-${at}))*exp(-(t-${at})*1.6)+0.12*sin(2*PI*${f * 2.01}*(t-${at}))*exp(-(t-${at})*3)+0.07*sin(2*PI*${f * 3.98}*(t-${at}))*exp(-(t-${at})*5)+0.15*(random(9)-0.5)*exp(-(t-${at})*300))`;

/** name → [expression, seconds, filter]. */
export const SFX = {
  // the hall: big air, a slow swell, a far low rumble (a bed: repeats)
  'sc-departures-hall': ['0.2*(random(61)-0.5)*(0.8+0.2*sin(2*PI*0.5*t))+0.07*sin(2*PI*41.2*t)*(0.7+0.3*sin(2*PI*0.25*t))+0.03*sin(2*PI*65.41*t)', 4, 'lowpass=f=1300,highpass=f=30'],
  // one flap landing: a plastic tick and its leaf behind it
  'sc-departures-flap': ['1.8*(random(62)-0.5)*exp(-t*420)+0.8*sin(2*PI*2600*t)*exp(-t*260)+gte(t,0.012)*1.2*(random(63)-0.5)*exp(-(t-0.012)*380)', 0.12, `highpass=f=400,lowpass=f=7500,aecho=0.6:0.4:40:0.2`],
  // a logo card dropping: a heavier flap with body
  'sc-departures-flapbig': ['1.0*(random(64)-0.5)*exp(-t*200)+0.6*sin(2*PI*(420*t-900*t*t))*exp(-t*50)', 0.3, `highpass=f=120,lowpass=f=6000,${HALL}`],
  // a row of flaps spinning: a dense train slowing down
  'sc-departures-clatter': ['(random(65)-0.5)*lt(mod(t*(95-80*t),1),0.2)*3.4*(1-t/0.5)', 0.5, `highpass=f=900,lowpass=f=8000,aecho=0.6:0.4:35|80:0.25|0.15`],
  // the minute hand jumping: a deep tock with a ring on C
  'sc-departures-tock': ['0.9*sin(2*PI*(196*t-30*t*t))*exp(-t*18)+0.32*sin(2*PI*1046.5*t)*exp(-t*9)+0.18*sin(2*PI*1568*t)*exp(-t*14)+0.5*(random(66)-0.5)*exp(-t*300)', 0.9, `lowpass=f=6000,${HALL},${fade(0.9, 0.2)}`],
  // the clock's soft tick
  'sc-departures-tick': ['0.6*(random(67)-0.5)*exp(-t*500)+0.35*sin(2*PI*3136*t)*exp(-t*300)', 0.08, 'highpass=f=600'],
  // the station chime before an announcement (no voice): G, E, C
  'sc-departures-chime': [`${bell(392, 0)}+${bell(329.63, 0.38)}+${bell(261.63, 0.76)}`, 2.6, `lowpass=f=5000,${HALL},${fade(2.6, 0.5)}`],
  // the chime in minor on the answer: E flat, C
  'sc-departures-chimelow': [`${bell(311.13, 0)}+${bell(261.63, 0.42, 1.1)}`, 2.4, `lowpass=f=4000,${HALL},${fade(2.4, 0.5)}`],
  // every flap on the board slamming at once
  'sc-departures-slam': ['1.2*(random(68)-0.5)*exp(-t*40)*(0.6+0.4*lt(mod(t*170,1),0.5))+0.9*sin(2*PI*(90*t-40*t*t))*exp(-t*12)', 0.6, `lowpass=f=7000,${HALL}`],
  // the hall lights cut: a breaker, the lamps' hum dying
  'sc-departures-lightsout': ['1.1*(random(69)-0.5)*exp(-t*120)+0.8*sin(2*PI*70*t)*exp(-t*20)+gte(t,0.02)*0.3*(sin(2*PI*130.81*(t-0.02))+0.4*sin(2*PI*261.63*(t-0.02)))*exp(-(t-0.02)*3.2)', 1.4, `lowpass=f=4000,${HALL},${fade(1.4, 0.3)}`],
};
export const NAMES = Object.keys(SFX);

export function render({ force = false } = {}) {
  fs.mkdirSync(DIR, { recursive: true });
  for (const [name, [expr, d, post]] of Object.entries(SFX)) {
    const out = path.join(DIR, `${name}.mp3`);
    if (!force && fs.existsSync(out)) continue;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=exprs='${expr}':s=${SR}:d=${d}`, ...(post ? ['-af', post] : []), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', out]);
  }
  return NAMES;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(render({ force: process.argv.includes('--force') }).length, 'sounds in', DIR);
