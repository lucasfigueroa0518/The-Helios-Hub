// Lock Screen's own instruments (scene hook, 2026-12-18): a phone buzzing face up on a wooden nightstand at night. All our
// own synthesis, written beside the cinematic kit (explainers/reel-ai-drama/kit/hooks/sfx/cine/) as `sc-lock_screen-*`, at
// their native level so a score's gain is the mix. Mono, 48 kbps; the room bed is 4 s and repeats.
//
//   node lib/reel-ai-drama/hooks/scenes/lock_screen.sounds.mjs [--force]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SFX_DIR = path.join(HERE, '..', '..', '..', '..', 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
const SR = 48000;
const fade = (d, f = 0.25) => `afade=t=out:st=${Math.max(0, d - f).toFixed(3)}:d=${f}`;

/** The haptic motor: a hum near 172 Hz with its rattle on the wood, gated on and off. */
const motor = (gate, seed) => `0.55*(${gate})*(0.5*sin(2*PI*172*t)+0.28*sin(2*PI*344*t+1)+0.12*sin(2*PI*516*t)+0.5*(random(${seed})-0.5)*abs(sin(2*PI*86*t)))`;
/** A two-note chime, glassy, tuned to C. */
const chime = (a, b) => `0.3*(sin(2*PI*${a}*t)+0.3*sin(2*PI*${a * 2}*t)*exp(-t*20))*exp(-t*16)+gte(t,0.09)*0.32*(sin(2*PI*${b}*(t-0.09))+0.25*sin(2*PI*${b * 2.01}*(t-0.09))*exp(-(t-0.09)*14))*exp(-(t-0.09)*6.5)`;

/** name → [expression, seconds, filter]. */
export const LOCK_SCREEN_SFX = {
  // a notification buzz: two short pulses, the phone's body rattling on the wood
  'sc-lock_screen-buzz': [motor('between(t,0.005,0.15)+between(t,0.245,0.39)', 61), 0.45, 'highpass=f=70,equalizer=f=240:t=q:w=1.2:g=6,lowpass=f=2600'],
  // the hit's long buzz, harder, its rattle growing then dying
  'sc-lock_screen-buzzlong': [`min(1,t/0.01)*(1-t/0.9)*0.7*(${motor('1', 62)})`, 0.9, 'highpass=f=60,equalizer=f=240:t=q:w=1.2:g=7,lowpass=f=3000'],
  // the phone's edge knocking the wood
  'sc-lock_screen-rattle': ['0.85*sin(2*PI*(230*t-400*t*t))*exp(-t*55)+0.55*(random(63)-0.5)*exp(-t*110)+0.2*sin(2*PI*1180*t)*exp(-t*80)', 0.12, 'lowpass=f=3800,highpass=f=80'],
  'sc-lock_screen-ping1': [chime(1568, 2093), 0.9, `highpass=f=400,${fade(0.9, 0.3)}`],
  'sc-lock_screen-ping2': [chime(1318.5, 1760), 0.9, `highpass=f=400,${fade(0.9, 0.3)}`],
  'sc-lock_screen-ping3': [chime(2093, 2637), 0.9, `highpass=f=400,${fade(0.9, 0.3)}`],
  // a heartbeat: lub, then dub
  'sc-lock_screen-heart': ['0.95*sin(2*PI*(58*t-30*t*t))*exp(-t*16)*lt(t,0.24)+gte(t,0.21)*0.7*sin(2*PI*(66*(t-0.21)-30*(t-0.21)*(t-0.21)))*exp(-(t-0.21)*19)+0.15*(random(64)-0.5)*exp(-t*60)', 0.6, 'lowpass=f=240'],
  // a bedroom at night: air, a faint far hum (a bed: repeats)
  'sc-lock_screen-room': ['0.22*(random(65)-0.5)+0.03*sin(2*PI*55*t)+0.015*sin(2*PI*110*t)', 4, 'lowpass=f=600,highpass=f=30'],
  // the screen waking: a soft glassy bloom on C
  'sc-lock_screen-wake': ['min(1,t/0.03)*exp(-t*3)*0.16*(sin(2*PI*523.25*t)+0.7*sin(2*PI*784*t)+0.5*sin(2*PI*1046.5*t))+0.2*(random(66)-0.5)*exp(-t*40)', 1.2, `lowpass=f=6000,${fade(1.2, 0.4)}`],
  // the notification bursting open: an air rush into a bright chord
  'sc-lock_screen-open': ['0.35*(random(67)-0.5)*min(1,t/0.02)*exp(-t*9)+min(1,t/0.05)*exp(-t*1.3)*0.13*(sin(2*PI*261.63*t)+sin(2*PI*392*t)+0.8*sin(2*PI*523.25*t)+0.6*sin(2*PI*659.25*t)+0.4*sin(2*PI*1046.5*t))', 2.2, `lowpass=f=7000,${fade(2.2, 0.6)}`],
  // the water glass on the nightstand shivering
  'sc-lock_screen-glass': ['0.16*sin(2*PI*2637*t)*exp(-t*9)+0.1*sin(2*PI*3951*t)*exp(-t*14)+0.06*sin(2*PI*5274*t)*exp(-t*20)', 0.6, `highpass=f=900,${fade(0.6, 0.2)}`],
};
export const LOCK_SCREEN_SFX_NAMES = Object.keys(LOCK_SCREEN_SFX);

export function renderLockScreenSfx({ force = false } = {}) {
  fs.mkdirSync(SFX_DIR, { recursive: true });
  for (const [name, [expr, d, post]] of Object.entries(LOCK_SCREEN_SFX)) {
    const out = path.join(SFX_DIR, `${name}.mp3`);
    if (!force && fs.existsSync(out)) continue;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=exprs='${expr}':s=${SR}:d=${d}`, ...(post ? ['-af', post] : []), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', out]);
  }
  return LOCK_SCREEN_SFX_NAMES;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(renderLockScreenSfx({ force: process.argv.includes('--force') }).length, 'sounds in', SFX_DIR);
