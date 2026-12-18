// Coin Toss's own instruments (scene hook, 2026-12-18): a heavy brass coin flicked, spinning in slow motion under one lamp,
// landing and rattling flat on a wooden table. All our own synthesis, written beside the cinematic kit
// (explainers/reel-ai-drama/kit/hooks/sfx/cine/) as `sc-coin_toss-*`, mono 48 kbps like the plates pair. The coin's partials
// are a struck disc's (inharmonic: 1, 1.62, 2.43, 3.13 over 2.6 kHz). Beds (the whirr, the lamp) are 4 s and repeat.
//
//   node lib/reel-ai-drama/hooks/scenes/coin_toss.sounds.mjs [--force]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SFX_DIR = path.join(HERE, '..', '..', '..', '..', 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
const SR = 48000;
const fade = (d, f = 0.25) => `afade=t=out:st=${Math.max(0, d - f).toFixed(3)}:d=${f}`;
/** The coin ringing, decay `k` (bigger = shorter). */
const ring = (k, a = 1) => `${a}*(0.3*sin(2*PI*2637*t)*exp(-t*${3 * k})+0.2*sin(2*PI*4272*t)*exp(-t*${4.5 * k})+0.14*sin(2*PI*6408*t)*exp(-t*${6 * k})+0.09*sin(2*PI*8254*t)*exp(-t*${8 * k}))`;

/** name → [expression, seconds, filter]. */
export const COIN_TOSS_SFX = {
  // the thumb's flick: a nail click, a thumb thump, and the coin ringing out
  'sc-coin_toss-flick': [`0.85*(random(100)-0.5)*exp(-t*650)+0.45*sin(2*PI*170*t)*exp(-t*55)+${ring(1)}`, 1.8, `highpass=f=90,${fade(1.8, 0.5)}`],
  // the coin turning through the air in slow motion: a flutter at the spin and the ring's ghost (a bed: repeats)
  'sc-coin_toss-whirr': ['(random(101)-0.5)*0.55*(0.3+0.7*pow(abs(sin(2*PI*5*t)),3))+0.05*sin(2*PI*2637*t)*abs(sin(2*PI*5*t))+0.03*sin(2*PI*4272*t)*abs(sin(2*PI*10*t))', 4, 'bandpass=f=2600:width_type=h:w=3600'],
  // a face catching the lamp: a high glint
  'sc-coin_toss-glint': ['0.26*sin(2*PI*3951*t)*exp(-t*5)+0.18*sin(2*PI*5274*t)*exp(-t*7)+0.1*sin(2*PI*7902*t)*exp(-t*10)+0.08*(random(102)-0.5)*exp(-t*300)', 1.1, `highpass=f=1500,${fade(1.1, 0.3)}`],
  // the coin's spin swelling past a face (a doppler of the ring)
  'sc-coin_toss-pass': ['min(1,t/0.12)*exp(-t*6)*0.8*sin(2*PI*(2400*t+600*t*t))+0.6*(random(103)-0.5)*min(1,t/0.1)*exp(-t*9)', 0.5, 'bandpass=f=3000:width_type=h:w=4000'],
  // the landing: a thud into the wood, a clank, the ring
  'sc-coin_toss-land': [`0.95*sin(2*PI*(118*t-55*t*t))*exp(-t*24)+0.6*(random(104)-0.5)*exp(-t*95)+${ring(1.3, 1.1)}`, 1.6, `highpass=f=45,${fade(1.6, 0.4)}`],
  // metal settling: the coin rattling flat, faster and faster, then the sudden stop (Euler's disk)
  'sc-coin_toss-settle': ['(0.5*(random(105)-0.5)+0.42*sin(2*PI*3100*t)+0.25*sin(2*PI*1900*t))*exp(-mod(7*t+24*t*t*t,1)*26)*(1-t/1.12)*lt(t,1.12)+0.1*sin(2*PI*(180*t+260*t*t))*(1-t/1.12)*lt(t,1.12)', 1.2, 'highpass=f=150,lowpass=f=9000'],
  // a single rattle tick on the wood (the coin's edge touching down as it wobbles)
  'sc-coin_toss-tick': [`0.7*(random(106)-0.5)*exp(-t*500)+0.4*sin(2*PI*260*t)*exp(-t*70)+${ring(3, 0.6)}`, 0.5, 'highpass=f=120'],
  // the lamp: its hum on C and the room (a bed: repeats)
  'sc-coin_toss-lamp': ['0.06*sin(2*PI*65.41*t)+0.05*sin(2*PI*130.81*t)+0.025*sin(2*PI*196*t)+0.012*sin(2*PI*261.63*t)+0.05*(random(107)-0.5)', 4, 'lowpass=f=1100'],
  // the camera dropping onto the coin: a short low rush
  'sc-coin_toss-drop': ['(random(108)-0.5)*min(1,t/0.08)*exp(-t*4)*1.2+0.5*sin(2*PI*(90*t-40*t*t))*exp(-t*6)', 0.9, `lowpass=f=1400,${fade(0.9, 0.3)}`],
};
export const COIN_TOSS_SFX_NAMES = Object.keys(COIN_TOSS_SFX);

export function renderCoinTossSfx({ force = false } = {}) {
  fs.mkdirSync(SFX_DIR, { recursive: true });
  for (const [name, [expr, d, post]] of Object.entries(COIN_TOSS_SFX)) {
    const out = path.join(SFX_DIR, `${name}.mp3`);
    if (!force && fs.existsSync(out)) continue;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=exprs='${expr}':s=${SR}:d=${d}`, ...(post ? ['-af', post] : []), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', out]);
  }
  return COIN_TOSS_SFX_NAMES;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(renderCoinTossSfx({ force: process.argv.includes('--force') }).length, 'sounds in', SFX_DIR);
