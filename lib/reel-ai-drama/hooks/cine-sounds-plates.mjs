// The plates hooks' own instruments (Projector Slides and Wall of Screens, rebuilt 2026-12-17 from the round-5 lab): all our
// own synthesis, tuned to C, written beside the cinematic kit (explainers/reel-ai-drama/kit/hooks/sfx/cine/) with a `pl-`
// prefix, at their native level so a score's level_db is the lab's gain. Mono at 48 kbps: synthesis needs no more, and the
// kit folder stays small. Beds (fan, hum, crackle) are 4 s and repeat; long tails are cut with a short fade.
//
//   node lib/reel-ai-drama/hooks/cine-sounds-plates.mjs [--force]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PLATES_SFX_DIR = path.join(HERE, '..', '..', '..', 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
const SR = 48000;
const fade = (d, f = 0.25) => `afade=t=out:st=${Math.max(0, d - f).toFixed(3)}:d=${f}`;
const r = (f) => Math.round(f);

/** The notes the scores play (Hz). Piano and glass by name `pl-pno<Hz>` / `pl-glass<Hz>`. */
export const PNO_HZ = [130.81, 155.56, 196, 233.08, 261.63, 311.13, 392, 523.25];
export const GLASS_HZ = [261.63, 329.63, 392, 523.25, 659.26, 784, 1046.5];
/** The projector's half-pitch pulses the shared kit lacks (it has 65, 98, 131, 196). */
export const PULSE_EXTRA_HZ = [77.78, 116.54, 155.56, 261.63];

const pno = (f) => `0.42*(sin(2*PI*${f}*t)+0.5*sin(4*PI*${f}*t)*exp(-t*2)+0.25*sin(6*PI*${f}*t)*exp(-t*4)+0.12*sin(8*PI*${f}*1.001*t)*exp(-t*6))*exp(-t*1.3)+0.18*(random(20)-0.5)*exp(-t*220)`;
const glass = (f) => `0.3*sin(2*PI*${f}*t)*exp(-t*2.6)+0.18*sin(2*PI*${f * 2.32}*t)*exp(-t*4.5)+0.1*sin(2*PI*${f * 4.25}*t)*exp(-t*8)+0.12*(random(27)-0.5)*exp(-t*400)`;
const pulse = (f) => `0.85*sin(2*PI*${f}*t*(1+0.5*exp(-t*35)))*exp(-t*6.5)+0.25*(random(4)-0.5)*exp(-t*90)`;
const chord = (freqs, w) => freqs.map((f, i) => `${w[i]}*(sin(2*PI*${f}*t)+0.35*sin(4*PI*${f}*1.002*t)*exp(-t*3)+0.15*sin(6*PI*${f}*t)*exp(-t*5))*exp(-t*0.9)`).join('+');
const trem = (f) => `min(1,t/0.5)*0.1*(${[1, 2, 3, 4, 5, 6].map((k) => `sin(2*PI*${f * k}*t)/${k}`).join('+')})*(0.6+0.4*sin(2*PI*12.5*t))`;

/** name → [expression, seconds, filter]. The lab's own expressions (hk/lab/h5.mjs, cine3.mjs), lengths trimmed to what is heard. */
export const PLATES_SFX = {
  // carousel advance: a latch click, then the tray's heavy ka-chunk
  'pl-advance': ['0.55*(random(50)-0.5)*exp(-t*240)+0.5*sin(2*PI*1900*t)*exp(-t*90)+gte(t,0.075)*(0.95*sin(2*PI*(98*(t-0.075)-30*(t-0.075)*(t-0.075)))*exp(-(t-0.075)*28)+0.55*(random(51)-0.5)*exp(-(t-0.075)*160))', 0.5, 'lowpass=f=4200,highpass=f=50'],
  // the lamp's cooling fan, with a hum on C (a bed: repeats)
  'pl-fan': ['0.2*(random(52)-0.5)*(0.85+0.15*sin(2*PI*23*t))+0.09*sin(2*PI*65.41*t)+0.05*sin(2*PI*130.81*t)', 4, 'lowpass=f=1300,highpass=f=45'],
  // the lamp striking: a switch, then the bulb's buzz blooming
  'pl-lampon': ['0.8*(random(53)-0.5)*exp(-t*160)+min(1,t/0.08)*exp(-t*1.4)*0.2*(sin(2*PI*130.81*t)+0.5*sin(2*PI*261.63*t)+0.3*sin(2*PI*392*t))', 1.6, `lowpass=f=5000,${fade(1.6)}`],
  // lens focus: a short geared turn
  'pl-focus': ['(random(54)-0.5)*lt(mod(t*95,1),0.18)*(1-t/0.32)*0.8', 0.32, 'bandpass=f=2400:width_type=h:w=1600'],
  // a set powering on: a deep thoom with a faint capacitor whine settling on C
  'pl-poweron': ['0.85*sin(2*PI*(52*t+26*t*t))*min(1,t/0.015)*exp(-t*5.5)+0.035*sin(2*PI*(4186-900*t)*t)*exp(-t*5)+0.25*(random(55)-0.5)*exp(-t*90)', 0.9, 'lowpass=f=6500'],
  // mains hum on C, a layer per bank of screens (a bed: repeats)
  'pl-hum': ['0.13*(sin(2*PI*65.41*t)+0.6*sin(2*PI*130.81*t)+0.3*sin(2*PI*196.2*t))+0.025*(random(56)-0.5)', 4, 'lowpass=f=900'],
  // a relay bank switching
  'pl-relay': ['0.7*(random(57)-0.5)*exp(-t*300)+0.6*sin(2*PI*2400*t)*exp(-t*120)+0.5*sin(2*PI*(160*t))*exp(-t*45)', 0.25, 'lowpass=f=6000,highpass=f=90'],
  // an old set's static: a short hiss burst
  'pl-static': ['(random(58)-0.5)*exp(-t*14)*1.3', 0.25, 'highpass=f=1500,lowpass=f=9000'],
  // the whole wall powering down: pitch falling to nothing
  'pl-powerdown': ['0.32*(sin(2*PI*(700*t-620*t*t))+0.5*sin(2*PI*(350*t-310*t*t)))*(1-t/0.56)', 0.56, 'lowpass=f=3200'],
  // old film: sparse crackle and a faint hiss (a bed: repeats)
  'pl-crackle': ['(random(24)-0.5)*gt(random(25),0.9975)*5+0.035*(random(26)-0.5)', 4, 'highpass=f=700,lowpass=f=6500'],
  // high major shimmer, slow bloom
  'pl-shimmer': ['min(1,t/0.5)*exp(-t*0.55)*0.11*(sin(2*PI*523.25*t)+sin(2*PI*659.25*1.002*t)+sin(2*PI*783.99*0.999*t)+sin(2*PI*1046.5*t)+0.6*sin(2*PI*1318.5*1.003*t))', 3, `lowpass=f=7000,${fade(3, 0.6)}`],
  'pl-tapestop': ['0.3*(sin(2*PI*130.81*(1-exp(-2.6*t))/2.6)+0.5*sin(4*PI*130.81*(1-exp(-2.6*t))/2.6)+0.3*sin(6*PI*196*(1-exp(-2.6*t))/2.6))*(1-t/1.1)', 1.1, 'lowpass=f=1800'],
  // collapse rumble
  'pl-rumble': ['(random(32)-0.5)*min(1,t/0.08)*exp(-t*1.1)*1.6', 2.5, `lowpass=f=160,${fade(2.5, 0.5)}`],
  'pl-tom65': ['0.95*sin(2*PI*(65.41*t-22.89*t*t))*exp(-t*4.5)+0.3*(random(22)-0.5)*exp(-t*45)', 1.1, 'lowpass=f=900'],
  'pl-clunk': ['0.9*sin(2*PI*(110*t-55*t*t))*exp(-t*15)+0.25*sin(2*PI*1318.5*t)*exp(-t*26)+0.18*sin(2*PI*2217*t)*exp(-t*34)+0.4*(random(30)-0.5)*exp(-t*130)', 0.55, 'lowpass=f=5000'],
  'pl-trem131': [trem(130.81), 2, `lowpass=f=2600,${fade(2, 0.3)}`],
  'pl-chsus': [chord([65.41, 130.81, 174.61, 196, 261.63], [0.38, 0.24, 0.17, 0.15, 0.1]), 2.6, fade(2.6, 0.5)],
  'pl-chmajor': [chord([65.41, 130.81, 164.81, 196, 261.63], [0.38, 0.24, 0.18, 0.15, 0.12]), 2.6, fade(2.6, 0.5)],
  'pl-chminor': [chord([65.41, 98, 130.81, 155.56, 196], [0.4, 0.25, 0.22, 0.16, 0.12]), 2.6, fade(2.6, 0.5)],
  ...Object.fromEntries(PNO_HZ.map((f) => [`pl-pno${r(f)}`, [pno(f), 2.2, `lowpass=f=2800,${fade(2.2, 0.35)}`]])),
  ...Object.fromEntries(GLASS_HZ.map((f) => [`pl-glass${r(f)}`, [glass(f), 1.4, `highpass=f=300,${fade(1.4, 0.3)}`]])),
  ...Object.fromEntries(PULSE_EXTRA_HZ.map((f) => [`pl-pulse${r(f)}`, [pulse(f), 0.7, 'lowpass=f=2400']])),
};
/** Every file this module writes, by name (appended to plan.js CINE_NAMES so the kit folder holds exactly what scores use). */
export const PLATES_SFX_NAMES = Object.keys(PLATES_SFX);

export function renderPlatesSfx({ force = false } = {}) {
  fs.mkdirSync(PLATES_SFX_DIR, { recursive: true });
  for (const [name, [expr, d, post]] of Object.entries(PLATES_SFX)) {
    const out = path.join(PLATES_SFX_DIR, `${name}.mp3`);
    if (!force && fs.existsSync(out)) continue;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=exprs='${expr}':s=${SR}:d=${d}`, ...(post ? ['-af', post] : []), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', out]);
  }
  return PLATES_SFX_NAMES;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(renderPlatesSfx({ force: process.argv.includes('--force') }).length, 'sounds in', PLATES_SFX_DIR);
