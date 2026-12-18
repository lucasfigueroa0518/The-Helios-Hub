// The cinematic hook kit (Slot, Decrypt, Bid Storm, Versus, Tower; Lucas, 2026-12-17): all our own synthesis, tuned to C,
// written to explainers/reel-ai-drama/kit/hooks/sfx/cine/ at its native level (a score's level_db is the lab's gain, so the
// approved balance holds). Unlike the bank above it, nothing here is onset-trimmed: a riser or reverse cymbal must end on
// its mark. Real foley (paper, pen, typewriter, shutter) comes from the voice-screened library by path, never copied.
//
//   node lib/reel-ai-drama/hooks/cine-sounds.mjs [--force]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CINE_DIR = path.join(HERE, '..', '..', '..', 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
const SR = 48000;

const harm = (f, n, det = 0) => Array.from({ length: n }, (_, k) => `sin(2*PI*${(f * (k + 1) * (1 + det)).toFixed(3)}*t)/${k + 1}`).join('+');
const riser = (d) => `pow(t/${d},2.2)*(0.18*sin(2*PI*130.81*${d}/log(2)*(pow(2,t/${d})-1))+0.14*sin(2*PI*261.63*${d}/log(2)*(pow(2,t/${d})-1))+0.1*sin(2*PI*523.25*${d}/log(2)*(pow(2,t/${d})-1))+0.5*(random(7)-0.5))`;
const pulse = (f) => `0.85*sin(2*PI*${f}*t*(1+0.5*exp(-t*35)))*exp(-t*6.5)+0.25*(random(4)-0.5)*exp(-t*90)`;

/** The pentatonic steps a build climbs (C major pentatonic, low register), as file names. */
export const PULSE_HZ = [65.41, 73.42, 82.41, 98, 110, 130.81, 146.83, 164.81, 196, 220];
export const RISER_SECONDS = [1, 1.5, 2, 2.5, 3];
export const REVCYM_SECONDS = [0.5, 1, 1.6];

/** name → [expression, seconds, filter]. The lab's air, whoosh and whir used a bandpass width read as Q, which left them silent; here it is in Hz. */
export const CINE = {
  boom: ['0.95*sin(2*PI*(60*t-15*t*t))*exp(-t*1.5)+0.5*(random(2)-0.5)*exp(-t*28)', 2.6, 'lowpass=f=320'],
  crack: ['(random(3)-0.5)*exp(-t*38)', 0.4, 'highpass=f=1800,lowpass=f=9000'],
  braam: [`0.22*(${harm(65.41, 14)}+${harm(65.41, 14, 0.006)}+0.7*(${harm(32.7, 10)}))*min(1,t*30)*exp(-t*1.1)`, 2.4, 'lowpass=f=1500,asoftclip=type=tanh'],
  ring: ['0.25*sin(2*PI*523.25*t)*exp(-t*2.2)+0.16*sin(2*PI*1187*t)*exp(-t*3.4)+0.1*sin(2*PI*1993*t)*exp(-t*5)+0.07*sin(2*PI*2917*t)*exp(-t*7)', 2.4, ''],
  chord: [['130.81', '196', '261.63', '329.63', '65.41'].map((f, i) => `${[0.3, 0.2, 0.2, 0.14, 0.4][i]}*(sin(2*PI*${f}*t)+0.35*sin(4*PI*${f}*t*1.002)*exp(-t*3)+0.15*sin(6*PI*${f}*t)*exp(-t*5))*exp(-t*0.9)`).join('+'), 3.2, ''],
  sub: ['0.9*sin(2*PI*(55*t-18*t*t))*exp(-t*2)', 1.6, ''],
  tick: ['0.6*(random(5)-0.5)*exp(-t*320)+0.35*sin(2*PI*1046.5*t)*exp(-t*110)+0.3*sin(2*PI*130.81*t)*exp(-t*40)', 0.12, 'lowpass=f=4200,highpass=f=90'],
  air: ['pow(sin(PI*t/0.45),2)*(random(9)-0.5)', 0.45, 'bandpass=f=1100:width_type=h:w=1400,lowpass=f=4000'],
  whoosh: ['pow(sin(PI*t/0.9),3)*(random(10)-0.5)*1.4', 0.9, 'bandpass=f=700:width_type=h:w=1200'],
  drone: [`0.16*(${harm(65.41, 8)}+${harm(98, 6, 0.004)}+${harm(130.81, 5, -0.003)})*(0.75+0.25*sin(2*PI*3.1*t))*min(1,t/1.2)`, 7, 'lowpass=f=650'],
  bowed: ['0.2*sin(2*PI*392*t+2*sin(2*PI*5.5*t))*min(1,t/0.8)*(0.6+0.4*sin(2*PI*0.7*t))+0.12*sin(2*PI*587.33*t*1.003)*min(1,t/1.2)', 6, 'lowpass=f=3000'],
  whir: ['0.35*(random(11)-0.5)*(0.6+0.4*sin(2*PI*17*t))*min(1,t/0.3)', 6, 'bandpass=f=420:width_type=h:w=500,lowpass=f=1200'],
  thud: ['0.9*sin(2*PI*(82*t-40*t*t))*exp(-t*9)+0.3*(random(12)-0.5)*exp(-t*60)', 0.6, 'lowpass=f=900'],
  ...Object.fromEntries(PULSE_HZ.map((f) => [`pulse${Math.round(f)}`, [pulse(f), 0.7, 'lowpass=f=2400']])),
  ...Object.fromEntries(RISER_SECONDS.map((d) => [`riser${Math.round(d * 10)}`, [riser(d), d, 'highpass=f=120,lowpass=f=7000']])),
  ...Object.fromEntries(REVCYM_SECONDS.map((d) => [`revcym${Math.round(d * 10)}`, [`pow(t/${d},3)*(random(8)-0.5)`, d, 'highpass=f=3500,lowpass=f=12000']])),
};

export function renderCine({ force = false } = {}) {
  fs.mkdirSync(CINE_DIR, { recursive: true });
  for (const [name, [expr, d, post]] of Object.entries(CINE)) {
    const out = path.join(CINE_DIR, `${name}.mp3`);
    if (!force && fs.existsSync(out)) continue;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=exprs='${expr}':s=${SR}:d=${d}`, ...(post ? ['-af', post] : []), '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '128k', out]);
  }
  return Object.keys(CINE);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(renderCine({ force: process.argv.includes('--force') }).length, 'sounds in', CINE_DIR);
