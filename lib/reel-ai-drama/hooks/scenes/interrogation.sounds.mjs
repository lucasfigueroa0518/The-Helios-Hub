// Interrogation Table's own instruments (scene hook, 2026-12-18): a concrete room, a steel table, one lamp swinging on a
// chain. All our own synthesis, written beside the cinematic kit (explainers/reel-ai-drama/kit/hooks/sfx/cine/) as
// `sc-interrogation-*`, at their native level so a score's gain is the mix. Mono, 48 kbps; the hum and room beds are 4 s
// and repeat. Paper on the table also uses the voice-screened library foley (paper-slide, paper-drop, cardboard).
//
//   node lib/reel-ai-drama/hooks/scenes/interrogation.sounds.mjs [--force]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SFX_DIR = path.join(HERE, '..', '..', '..', '..', 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
const SR = 48000;
const fade = (d, f = 0.25) => `afade=t=out:st=${Math.max(0, d - f).toFixed(3)}:d=${f}`;

/** A chain link's squeak: a rubbing tone that wanders in pitch, with grit. */
const creak = (f, wob, seed) => `min(1,t/0.04)*(1-t/0.62)*(0.55*sin(2*PI*${f}*t+${wob}*sin(2*PI*5.5*t))*(0.6+0.4*sin(2*PI*31*t))+0.35*(random(${seed})-0.5)*(0.5+0.5*sin(2*PI*47*t)))`;
/** A glossy print slapped flat on steel: a sharp paper crack and the table's dull ring. */
const slap = (seed, ring) => `1.2*(random(${seed})-0.5)*exp(-t*70)+0.5*sin(2*PI*(140*t-120*t*t))*exp(-t*30)+0.08*sin(2*PI*${ring}*t)*exp(-t*9)+0.05*sin(2*PI*${ring * 2.71}*t)*exp(-t*14)`;

/** name → [expression, seconds, filter]. */
export const INTERROGATION_SFX = {
  // the lamp switched on: a heavy toggle and the bulb's tick of filament
  'sc-interrogation-clank': ['0.9*(random(71)-0.5)*exp(-t*220)+0.6*sin(2*PI*(180*t))*exp(-t*40)+0.25*sin(2*PI*2300*t)*exp(-t*70)+gte(t,0.03)*0.2*(random(72)-0.5)*exp(-(t-0.03)*90)', 0.4, 'lowpass=f=6500,highpass=f=60'],
  // the bulb's mains hum, on C (a bed: repeats)
  'sc-interrogation-hum': ['0.11*(sin(2*PI*130.81*t)+0.5*sin(2*PI*261.63*t)+0.25*sin(2*PI*392*t))*(0.85+0.15*sin(2*PI*0.7*t))+0.02*(random(73)-0.5)', 4, 'lowpass=f=1400'],
  // a concrete room: low air (a bed: repeats)
  'sc-interrogation-room': ['0.22*(random(74)-0.5)+0.02*sin(2*PI*48*t)', 4, 'lowpass=f=420,highpass=f=25'],
  'sc-interrogation-slap1': [slap(75, 523.25), 0.7, `highpass=f=90,lowpass=f=7500,${fade(0.7, 0.3)}`],
  'sc-interrogation-slap2': [slap(76, 659.25), 0.7, `highpass=f=90,lowpass=f=7000,${fade(0.7, 0.3)}`],
  'sc-interrogation-creak1': [creak(880, 9, 77), 0.62, 'bandpass=f=1100:width_type=h:w=1400'],
  'sc-interrogation-creak2': [creak(660, 12, 78), 0.62, 'bandpass=f=900:width_type=h:w=1200'],
  // the chain jerking taut: a quick run of small metal clinks
  'sc-interrogation-chain': [`${[0, 0.025, 0.05, 0.08, 0.11].map((d, i) => `gte(t,${d})*(0.35*sin(2*PI*${2800 + 330 * i}*(t-${d}))+0.3*(random(${80 + i})-0.5))*exp(-(t-${d})*60)`).join('+')}`, 0.4, 'highpass=f=900,lowpass=f=9000'],
  // the lamp's arc through the air
  'sc-interrogation-swing': ['(random(79)-0.5)*sin(PI*t/0.55)*sin(PI*t/0.55)*1.3', 0.55, 'bandpass=f=700:width_type=h:w=900'],
  // the one low hit
  'sc-interrogation-lowhit': ['0.8*sin(2*PI*(52*t-14*t*t))*min(1,t/0.006)*exp(-t*2.2)+0.35*sin(2*PI*104*t)*exp(-t*5)+0.3*(random(85)-0.5)*exp(-t*35)', 2.4, `lowpass=f=700,${fade(2.4, 0.6)}`],
  // a rubber stamp thumped onto paper on steel
  'sc-interrogation-stamp': ['0.9*sin(2*PI*(95*t-60*t*t))*exp(-t*28)+0.7*(random(86)-0.5)*exp(-t*90)+0.15*sin(2*PI*392*t)*exp(-t*12)', 0.5, 'lowpass=f=4200,highpass=f=45'],
  // the wall clock: tick, then a lower tock
  'sc-interrogation-tick': ['0.7*(random(87)-0.5)*exp(-t*400)+0.45*sin(2*PI*3136*t)*exp(-t*120)+0.25*sin(2*PI*1568*t)*exp(-t*90)', 0.12, 'highpass=f=600'],
  'sc-interrogation-tock': ['0.7*(random(88)-0.5)*exp(-t*380)+0.45*sin(2*PI*2349*t)*exp(-t*110)+0.25*sin(2*PI*1175*t)*exp(-t*80)', 0.12, 'highpass=f=500'],
  // the bulb's filament crackling as the lamp is jolted
  'sc-interrogation-flick': ['(random(89)-0.5)*gt(random(90),0.93)*3*exp(-t*9)+0.12*sin(2*PI*130.81*t)*(0.5+0.5*sin(2*PI*31*t))*exp(-t*7)', 0.35, 'highpass=f=200,lowpass=f=7000'],
};
export const INTERROGATION_SFX_NAMES = Object.keys(INTERROGATION_SFX);

export function renderInterrogationSfx({ force = false } = {}) {
  fs.mkdirSync(SFX_DIR, { recursive: true });
  for (const [name, [expr, d, post]] of Object.entries(INTERROGATION_SFX)) {
    const out = path.join(SFX_DIR, `${name}.mp3`);
    if (!force && fs.existsSync(out)) continue;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=exprs='${expr}':s=${SR}:d=${d}`, ...(post ? ['-af', post] : []), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', out]);
  }
  return INTERROGATION_SFX_NAMES;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(renderInterrogationSfx({ force: process.argv.includes('--force') }).length, 'sounds in', SFX_DIR);
