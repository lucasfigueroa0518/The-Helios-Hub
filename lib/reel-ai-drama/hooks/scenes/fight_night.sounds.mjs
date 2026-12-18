// Fight Night's own instruments (scene hook, 2026-12-18): an arena before the first bell. All our own synthesis (no voices, no
// words: the crowd is shaped noise, never speech), tuned to C where pitched, written beside the cinematic kit
// (explainers/reel-ai-drama/kit/hooks/sfx/cine/) as `sc-fight_night-*`, mono 48 kbps, at native level so a score's gain is
// the mix. Beds (crowd, hall) are 4 s and repeat.
//
//   node lib/reel-ai-drama/hooks/scenes/fight_night.sounds.mjs [--force]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SFX_DIR = path.join(HERE, '..', '..', '..', '..', 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
const SR = 48000;
const fade = (d, f = 0.25) => `afade=t=out:st=${Math.max(0, d - f).toFixed(3)}:d=${f}`;
const N = (name) => `sc-fight_night-${name}`;

// A crowd with no words: two bands of noise breathing at unrelated rates (a stadium's wash), never formant-shaped speech.
const crowd = (env) => `(${env})*((random(1)-0.5)*(0.75+0.15*sin(2*PI*0.7*t)+0.1*sin(2*PI*1.9*t+1))+0.6*(random(2)-0.5)*(0.7+0.3*sin(2*PI*0.45*t+2)))`;
// A boxing bell: one bronze strike, inharmonic partials over a 1.2 kHz fundamental.
const bell = `0.5*sin(2*PI*1180*t)*exp(-t*2.2)+0.32*sin(2*PI*1180*2.76*t)*exp(-t*3.5)+0.2*sin(2*PI*1180*5.4*t)*exp(-t*6)+0.12*sin(2*PI*1180*8.93*t)*exp(-t*9)+0.25*sin(2*PI*590*t)*exp(-t*1.6)+0.6*(random(3)-0.5)*exp(-t*300)`;

/** name → [expression, seconds, filter]. */
export const FIGHT_NIGHT_SFX = {
  // the crowd in the dark, waiting (a bed: repeats)
  [N('crowd')]: [crowd('0.55'), 4, 'highpass=f=180,lowpass=f=2400,equalizer=f=700:t=q:w=1:g=4'],
  // the crowd rising as the second side lights up
  [N('swell')]: [crowd('0.9*pow(min(1,t/2.4),1.6)'), 2.5, `highpass=f=160,lowpass=f=3600,equalizer=f=900:t=q:w=1:g=5,${fade(2.5, 0.1)}`],
  // the roar on the bell
  [N('roar')]: [crowd('1.1*min(1,t/0.06)*exp(-t*0.55)'), 3, `highpass=f=140,lowpass=f=4200,equalizer=f=1000:t=q:w=1:g=5,${fade(3, 0.6)}`],
  // the arena's hall: PA mains hum and air (a bed: repeats)
  [N('hall')]: ['0.1*(sin(2*PI*65.41*t)+0.5*sin(2*PI*130.81*t)+0.25*sin(2*PI*196.2*t))+0.08*(random(4)-0.5)', 4, 'lowpass=f=1100'],
  // the ring bell
  [N('bell')]: [bell, 1.8, `highpass=f=300,${fade(1.8, 0.4)}`],
  // a follow spot banging on: the contactor's clank, the lamp's thump and its hum
  [N('spot')]: ['0.9*sin(2*PI*(72*t-20*t*t))*exp(-t*9)+0.35*sin(2*PI*930*t)*exp(-t*28)+0.25*sin(2*PI*1470*t)*exp(-t*36)+0.7*(random(5)-0.5)*exp(-t*180)+0.12*min(1,t/0.05)*exp(-t*2.5)*(sin(2*PI*130.81*t)+0.5*sin(2*PI*261.63*t))', 1.1, `lowpass=f=6000,${fade(1.1, 0.3)}`],
  // a giant LED screen powering on: a deep thoom, a rising buzz and a bright electrical edge
  [N('screen')]: ['0.8*sin(2*PI*(44*t+30*t*t))*min(1,t/0.01)*exp(-t*4.5)+0.14*sin(2*PI*(98*t+60*t*t))*exp(-t*3)+0.06*sin(2*PI*(3136+400*t)*t)*exp(-t*7)+0.35*(random(6)-0.5)*exp(-t*70)', 0.9, 'lowpass=f=7500'],
  // the walk-out drum: a big low tom
  [N('drum')]: ['0.95*sin(2*PI*(78*t-34*t*t))*exp(-t*7.5)+0.35*sin(2*PI*(156*t-60*t*t))*exp(-t*14)+0.4*(random(7)-0.5)*exp(-t*70)', 0.7, 'lowpass=f=1600'],
  // a camera flash in the stands
  [N('flash')]: ['0.6*(random(8)-0.5)*exp(-t*90)+0.2*sin(2*PI*3300*t)*exp(-t*60)+0.05*sin(2*PI*(5000+9000*t)*t)*exp(-t*30)', 0.18, 'highpass=f=1200'],
  // both screens flaring on the bell: an electrical surge sweeping up
  [N('flare')]: ['0.3*sin(2*PI*(180*t+1700*t*t))*min(1,t/0.02)*exp(-t*4)+0.5*(random(9)-0.5)*exp(-t*6)', 0.7, `highpass=f=150,lowpass=f=8000,${fade(0.7, 0.2)}`],
};
export const FIGHT_NIGHT_SFX_NAMES = Object.keys(FIGHT_NIGHT_SFX);

export function renderFightNightSfx({ force = false } = {}) {
  fs.mkdirSync(SFX_DIR, { recursive: true });
  for (const [name, [expr, d, post]] of Object.entries(FIGHT_NIGHT_SFX)) {
    const out = path.join(SFX_DIR, `${name}.mp3`);
    if (!force && fs.existsSync(out)) continue;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=exprs='${expr}':s=${SR}:d=${d}`, ...(post ? ['-af', post] : []), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', out]);
  }
  return FIGHT_NIGHT_SFX_NAMES;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(renderFightNightSfx({ force: process.argv.includes('--force') }).length, 'sounds in', SFX_DIR);
