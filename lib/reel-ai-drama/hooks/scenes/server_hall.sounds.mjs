// Server Hall's own instruments (scene hook, 2026-12-18): our own synthesis, tuned to C, written beside the cinematic kit
// (explainers/reel-ai-drama/kit/hooks/sfx/cine/) as `sc-server_hall-*`, at their native level so a score's level is its gain.
// Mono at 48 kbps, as the plates pair. The fan bed is 4 s and repeats.
//
//   node lib/reel-ai-drama/hooks/scenes/server_hall.sounds.mjs [--force]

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
  // the aisle: a wall of fans, the mains under them, a thin whine (a bed: repeats)
  'sc-server_hall-fans': ['0.24*(random(81)-0.5)*(0.92+0.08*sin(2*PI*31*t))+0.05*sin(2*PI*130.81*t)+0.03*sin(2*PI*261.63*t)+0.008*sin(2*PI*3520*t)', 4, 'lowpass=f=5000,highpass=f=50'],
  // a rack's status beep
  'sc-server_hall-beep': ['0.4*sin(2*PI*2093*t)*lt(t,0.06)*min(1,t/0.004)+0.2*sin(2*PI*4186*t)*lt(t,0.06)*min(1,t/0.004)', 0.08, 'afade=t=out:st=0.055:d=0.02'],
  // light racing up the aisle toward the camera
  'sc-server_hall-race': ['0.42*sin(2*PI*(300*t+2600*t*t))*pow(t/0.4,1.3)*(1-pow(t/0.4,10))+0.2*(random(82)-0.5)*pow(t/0.4,2)*(1-pow(t/0.4,10))', 0.4, 'highpass=f=200,lowpass=f=9000'],
  // a picture landing on a door: a glassy tick
  'sc-server_hall-pane': ['0.6*(random(87)-0.5)*exp(-t*350)+0.3*sin(2*PI*3520*t)*exp(-t*80)+0.15*sin(2*PI*1760*t)*exp(-t*40)', 0.2, 'highpass=f=700'],
  // the breaker: every rack cut at once
  'sc-server_hall-clunk': ['1.2*(random(83)-0.5)*exp(-t*90)+0.95*sin(2*PI*(80*t-30*t*t))*exp(-t*12)', 0.7, 'lowpass=f=6000,aecho=0.7:0.5:40|90:0.3|0.2'],
  // the fans spinning down to nothing
  'sc-server_hall-spindown': ['0.28*(random(84)-0.5)*pow(1-t/2.6,2.2)+0.14*sin(2*PI*(260*t-50*t*t))*(1-t/2.6)+0.05*sin(2*PI*(3520*t-660*t*t))*(1-t/2.6)', 2.6, 'lowpass=f=4500'],
  // the alarm: two low tones (no voice)
  'sc-server_hall-alarm': ['0.3*(sin(2*PI*311.13*t)*lt(mod(t,0.6),0.3)+sin(2*PI*261.63*t)*gte(mod(t,0.6),0.3))*min(1,t/0.02)*(1-t/1.8)', 1.8, 'lowpass=f=2200,aecho=0.7:0.5:60:0.3,volume=6dB'],
  // disks seeking
  'sc-server_hall-disk': ['2.2*(random(85)-0.5)*gt(random(86),0.985)', 0.4, 'highpass=f=1500,lowpass=f=8000'],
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
