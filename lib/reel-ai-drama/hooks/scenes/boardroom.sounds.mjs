// Boardroom's own instruments (scene hook, 2026-12-18): a boardroom at night, rain on the glass. All our own synthesis, tuned
// to C where pitched, written beside the cinematic kit (explainers/reel-ai-drama/kit/hooks/sfx/cine/) as `sc-boardroom-*`,
// mono 48 kbps, at native level. The real rain comes from the voice-screened library by path.
//
//   node lib/reel-ai-drama/hooks/scenes/boardroom.sounds.mjs [--force]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SFX_DIR = path.join(HERE, '..', '..', '..', '..', 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
const SR = 48000;
const fade = (d, f = 0.25) => `afade=t=out:st=${Math.max(0, d - f).toFixed(3)}:d=${f}`;
const N = (name) => `sc-boardroom-${name}`;
const r = (f) => Math.round(f);

/** The brass notes the nameplates ring as they catch the light (C minor pentatonic, climbing). */
export const PLATE_HZ = [261.63, 311.13, 349.23, 392, 466.16, 523.25];
/** A small brass plate struck lightly: inharmonic partials over the note. */
const brass = (f) => `0.4*sin(2*PI*${f}*t)*exp(-t*3.2)+0.22*sin(2*PI*${f * 2.92}*t)*exp(-t*6)+0.14*sin(2*PI*${f * 5.1}*t)*exp(-t*10)+0.35*(random(1)-0.5)*exp(-t*500)`;

/** name → [expression, seconds, filter]. */
export const BOARDROOM_SFX = {
  // rain beading and running on the glass: sparse droplet ticks over a soft wash (a bed: repeats)
  [N('patter')]: ['(random(2)-0.5)*gt(random(3),0.993)*3+0.06*(random(4)-0.5)', 4, 'highpass=f=1800,lowpass=f=9000'],
  // the room at night: a low HVAC hum (a bed: repeats)
  [N('hum')]: ['0.12*sin(2*PI*65.41*t)+0.05*sin(2*PI*130.81*t)+0.12*(random(5)-0.5)', 4, 'lowpass=f=360'],
  // thunder far off over the city
  [N('thunder')]: ['(random(6)-0.5)*min(1,t/0.25)*exp(-t*1.2)*(1+0.6*sin(2*PI*3.3*t)*sin(2*PI*1.1*t))*7', 3, `lowpass=f=220,${fade(3, 0.6)}`],
  // the close strike on the hit: a crack, then the rumble
  [N('strike')]: ['0.9*(random(7)-0.5)*exp(-t*24)+(random(8)-0.5)*min(1,t/0.05)*exp(-t*1.1)*1.3', 2.6, `lowpass=f=2600,${fade(2.6, 0.5)}`],
  // a light finding a nameplate: a soft relay tick
  [N('light')]: ['0.6*(random(9)-0.5)*exp(-t*380)+0.35*sin(2*PI*2600*t)*exp(-t*160)+0.25*sin(2*PI*(110*t))*exp(-t*40)', 0.2, 'lowpass=f=7000,highpass=f=80'],
  // a blank plate glinting as the light passes
  [N('glint')]: ['0.18*sin(2*PI*2093*t)*exp(-t*12)+0.12*sin(2*PI*3136*t)*exp(-t*16)+0.08*sin(2*PI*4186*t)*exp(-t*22)', 0.4, 'highpass=f=900'],
  // the head plate swept off the table: brass skidding on lacquer
  [N('sweep')]: ['(random(1)-0.5)*sin(PI*min(1,t/0.32))*(0.7+0.3*sin(2*PI*41*t))*1.2+0.15*sin(2*PI*(900*t+400*t*t))*exp(-t*6)', 0.32, 'bandpass=f=1400:width_type=h:w=1800'],
  // ...and landing: a brass clatter, bouncing
  [N('clatter')]: [`${[0, 0.13, 0.22, 0.28].map((d, i) => `gte(t,${d})*${[0.9, 0.55, 0.35, 0.2][i]}*(sin(2*PI*${[740, 820, 700, 780][i]}*(t-${d}))*exp(-(t-${d})*14)+0.6*sin(2*PI*${[2160, 2390, 2040, 2280][i]}*(t-${d}))*exp(-(t-${d})*22)+0.8*(random(1)-0.5)*exp(-(t-${d})*200))`).join('+')}`, 0.9, `highpass=f=200,${fade(0.9, 0.3)}`],
  // the wall clock
  [N('tick')]: ['0.7*(random(2)-0.5)*exp(-t*420)+0.4*sin(2*PI*1975*t)*exp(-t*90)', 0.1, 'highpass=f=500'],
  ...Object.fromEntries(PLATE_HZ.map((f) => [N(`brass${r(f)}`), [brass(f), 1.4, `highpass=f=150,${fade(1.4, 0.3)}`]])),
};
export const BOARDROOM_SFX_NAMES = Object.keys(BOARDROOM_SFX);

export function renderBoardroomSfx({ force = false } = {}) {
  fs.mkdirSync(SFX_DIR, { recursive: true });
  for (const [name, [expr, d, post]] of Object.entries(BOARDROOM_SFX)) {
    const out = path.join(SFX_DIR, `${name}.mp3`);
    if (!force && fs.existsSync(out)) continue;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=exprs='${expr}':s=${SR}:d=${d}`, ...(post ? ['-af', post] : []), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', out]);
  }
  return BOARDROOM_SFX_NAMES;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(renderBoardroomSfx({ force: process.argv.includes('--force') }).length, 'sounds in', SFX_DIR);
