// Home Movie's own instruments (scene hook, 2026-12-18): an 8mm projector in a small room, then a cinema-sized swell. All our
// own synthesis, tuned to C, written beside the cinematic kit (explainers/reel-ai-drama/kit/hooks/sfx/cine/) as
// `sc-home_movie-*`, mono 48 kbps like the plates pair. Beds (the rattle, the cinema's air) are 4 s and repeat seamlessly.
//
//   node lib/reel-ai-drama/hooks/scenes/home_movie.sounds.mjs [--force]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SFX_DIR = path.join(HERE, '..', '..', '..', '..', 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
const SR = 48000;
const fade = (d, f = 0.25) => `afade=t=out:st=${Math.max(0, d - f).toFixed(3)}:d=${f}`;

/** The claw pulling film through the gate at `fps` frames a second: a click and a metal tick per frame, the shutter's flutter
 *  at twice the rate, the motor's hum on C. A whole number of frames in 4 s, so the bed repeats without a seam. */
const rattle = (fps, seed) => {
  const p = (1 / fps).toFixed(5);
  return `0.55*(random(${seed})-0.5)*exp(-mod(t,${p})*420)+0.22*sin(2*PI*1760*t)*exp(-mod(t,${p})*260)+0.3*sin(2*PI*196*t)*exp(-mod(t,${p})*90)` +
    `+0.1*(random(${seed + 1})-0.5)*(0.5+0.5*sin(2*PI*${fps * 2}*t))+0.07*sin(2*PI*130.81*t)+0.04*sin(2*PI*261.63*t)`;
};
/** A big chord on C swelling in, wide and slow, as a cinema's sound system would play it. */
const swell = (freqs, w) => `min(1,t/0.35)*exp(-t*0.75)*(${freqs.map((f, i) => `${w[i]}*(sin(2*PI*${f}*t)+0.5*sin(2*PI*${f * 1.004}*t)+0.3*sin(4*PI*${f}*t)+0.15*sin(6*PI*${f * 0.998}*t))`).join('+')})`;

/** name → [expression, seconds, filter]. */
export const HOME_MOVIE_SFX = {
  // the bed: an 8mm projector running at 18 frames a second
  'sc-home_movie-rattle': [rattle(18, 80), 4, 'lowpass=f=6000,highpass=f=70'],
  // the same projector racing (the build into the hit)
  'sc-home_movie-rattle24': [rattle(24, 82), 4, 'lowpass=f=6500,highpass=f=70'],
  // the motor starting: a switch, then the whine winding up to speed under the first clicks
  'sc-home_movie-motor': ['0.9*(random(84)-0.5)*exp(-t*180)+min(1,t/0.25)*exp(-t*0.9)*0.4*sin(2*PI*(90*t+70*t*t))+min(1,t/0.4)*1.0*(random(85)-0.5)*exp(-mod(t,0.0556)*420)*(1-exp(-t*6))', 1.4, `lowpass=f=5500,highpass=f=60,${fade(1.4, 0.3)}`],
  // a splice running through the gate: a pop, a thump of the frame line, a little crackle
  'sc-home_movie-splice': ['0.9*(random(86)-0.5)*exp(-t*260)+0.75*sin(2*PI*(140*t-60*t*t))*exp(-t*30)+0.35*(random(87)-0.5)*gt(random(88),0.93)*exp(-t*9)', 0.35, 'lowpass=f=5000,highpass=f=50'],
  // the gate jumping: a short burst of fast claw clicks
  'sc-home_movie-gate': ['0.7*(random(89)-0.5)*exp(-mod(t,0.022)*520)*(1-t/0.2)+0.2*sin(2*PI*2093*t)*exp(-t*30)', 0.2, 'highpass=f=400,lowpass=f=7000'],
  // the lamp flaring as a splice passes: a soft electric bloom on C
  'sc-home_movie-flare': ['min(1,t/0.03)*exp(-t*7)*0.3*(sin(2*PI*523.25*t)+0.6*sin(2*PI*784*t)+0.4*sin(2*PI*1046.5*t))+0.15*(random(90)-0.5)*exp(-t*40)', 0.6, `highpass=f=200,${fade(0.6, 0.2)}`],
  // the pull back through the wall: a wide falling rush of air
  'sc-home_movie-rush': ['(random(91)-0.5)*min(1,t/0.12)*exp(-t*2.2)*3.6*(0.6+0.4*sin(2*PI*(9-6*t)*t))', 1.4, `bandpass=f=900:width_type=h:w=1400,${fade(1.4, 0.4)}`],
  // the cinema-sized swell: C major across four octaves, with the hall's echo
  'sc-home_movie-swell': [swell([65.41, 130.81, 196, 261.63, 329.63, 392, 523.25], [0.34, 0.26, 0.2, 0.16, 0.12, 0.1, 0.06]), 3.6, `aecho=0.8:0.7:70|140|230:0.35|0.25|0.15,lowpass=f=6000,${fade(3.6, 0.8)}`],
  // the cinema's low boom with a long hall tail
  'sc-home_movie-hallboom': ['0.95*sin(2*PI*(55*t-8*t*t))*exp(-t*2.2)+0.4*(random(92)-0.5)*exp(-t*14)', 2.6, `aecho=0.8:0.8:90|180:0.4|0.25,lowpass=f=700,${fade(2.6, 0.6)}`],
  // the cinema's air: a big room's low rumble and hiss (a bed: repeats)
  'sc-home_movie-hall': ['0.32*(random(93)-0.5)+0.05*sin(2*PI*65.41*t)', 4, 'lowpass=f=420,highpass=f=30'],
};
export const HOME_MOVIE_SFX_NAMES = Object.keys(HOME_MOVIE_SFX);

export function renderHomeMovieSfx({ force = false } = {}) {
  fs.mkdirSync(SFX_DIR, { recursive: true });
  for (const [name, [expr, d, post]] of Object.entries(HOME_MOVIE_SFX)) {
    const out = path.join(SFX_DIR, `${name}.mp3`);
    if (!force && fs.existsSync(out)) continue;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=exprs='${expr}':s=${SR}:d=${d}`, ...(post ? ['-af', post] : []), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', out]);
  }
  return HOME_MOVIE_SFX_NAMES;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(renderHomeMovieSfx({ force: process.argv.includes('--force') }).length, 'sounds in', SFX_DIR);
