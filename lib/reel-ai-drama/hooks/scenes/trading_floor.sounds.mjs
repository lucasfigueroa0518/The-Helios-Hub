// Trading Floor's own instruments (scene hook, 2026-12-18): our own synthesis, tuned to C, written beside the cinematic kit
// (explainers/reel-ai-drama/kit/hooks/sfx/cine/) as `sc-trading_floor-*`, at their native level so a score's level is its gain.
// Mono at 48 kbps, as the plates pair. The room bed is 4 s and repeats.
//
//   node lib/reel-ai-drama/hooks/scenes/trading_floor.sounds.mjs [--force]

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
  // the floor: air handling, far keyboards, a soft electronic chirp now and then (a bed: repeats)
  'sc-trading_floor-room': ['0.13*(random(71)-0.5)+0.9*(random(72)-0.5)*gt(random(73),0.9988)+0.025*sin(2*PI*1046.5*t)*gt(sin(2*PI*0.9*t),0.985)+0.04*sin(2*PI*65.41*t)', 4, 'lowpass=f=3500,highpass=f=50,aecho=0.7:0.5:50|110:0.25|0.15,volume=8dB'],
  // a quote passing on the ticker: a soft blip on G, and one on E
  'sc-trading_floor-blip': ['0.45*sin(2*PI*1568*t)*exp(-t*60)+0.2*sin(2*PI*3136*t)*exp(-t*110)', 0.14, ''],
  'sc-trading_floor-blip2': ['0.45*sin(2*PI*1318.5*t)*exp(-t*60)+0.2*sin(2*PI*2637*t)*exp(-t*110)', 0.14, ''],
  // the LED board switching a picture on: a thump and a bright buzz
  'sc-trading_floor-board': ['0.9*sin(2*PI*(55*t+30*t*t))*min(1,t/0.01)*exp(-t*7)+0.3*(random(74)-0.5)*exp(-t*40)+0.1*sin(2*PI*2093*t)*exp(-t*10)*(0.6+0.4*sin(2*PI*120*t))', 0.7, 'lowpass=f=7000'],
  // a digit or letter flipping on the board
  'sc-trading_floor-count': ['1.4*(random(75)-0.5)*exp(-t*600)+0.5*sin(2*PI*2349*t)*exp(-t*250)', 0.05, 'highpass=f=500'],
  // the exchange bell: a hammer ringing a bell on C
  'sc-trading_floor-bell': ['(0.55+0.45*abs(sin(2*PI*9*t)))*(0.3*sin(2*PI*523.25*t)+0.2*sin(2*PI*1444*t)+0.12*sin(2*PI*2825*t)+0.08*sin(2*PI*4100*t))*min(1,t/0.004)*exp(-t*0.9)+0.25*(random(76)-0.5)*gt(mod(t*18,1),0.92)*exp(-t*1.5)', 2.6, "lowpass=f=8000,aecho=0.7:0.5:60|140:0.3|0.18,afade=t=out:st=2.0:d=0.6,volume=7dB"],
  // the board freezing: every panel latching at once, a glassy stop
  'sc-trading_floor-freeze': ['1.2*(random(77)-0.5)*exp(-t*70)+0.8*sin(2*PI*(110*t-50*t*t))*exp(-t*12)+0.25*sin(2*PI*2093*t)*exp(-t*6)+0.15*sin(2*PI*3136*t)*exp(-t*8)', 0.9, 'lowpass=f=9000,afade=t=out:st=0.7:d=0.2,volume=-2dB'],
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
