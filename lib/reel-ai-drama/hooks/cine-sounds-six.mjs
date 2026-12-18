// The six hooks' own instruments (Redacted, Deadline, Vote, Then/Now, Table, Fork; Lucas, 2026-12-17): the lab's round-3
// synthesis (hk/lab/cine3.mjs), all our own, tuned to C, written beside the cinematic kit as explainers/reel-ai-drama/kit/hooks/
// sfx/cine/six-*.mp3. The shared boom, sub, braam, crack, ring, air, drone, bowed, whir, thud, pulses, risers and reverse
// cymbals come from cine-sounds.mjs; real paper, pen, tear, cord and page foley comes from the voice-screened library by path.
// No voice can be in any of these (pure tones and noise). Mono unless panned: Fork's two roads sit left and right, as in the lab.
// Notes are named by their rounded frequency (six-pno131 is C3); a reversed piano note is rendered at several lengths so a
// swell can end on its mark on any line.
//
//   node lib/reel-ai-drama/hooks/cine-sounds-six.mjs [--force]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CINE_DIR = path.join(HERE, '..', '..', '..', 'explainers', 'reel-ai-drama', 'kit', 'hooks', 'sfx', 'cine');
const SR = 48000;

const harm = (f, n, det = 0) => Array.from({ length: n }, (_, k) => `sin(2*PI*${(f * (k + 1) * (1 + det)).toFixed(3)}*t)/${k + 1}`).join('+');
const hz = (f) => Math.round(f);

// ── The lab's instruments (cine3.mjs), expression → seconds → filter ──────────────────────────────
const pno = (f) => `0.42*(sin(2*PI*${f}*t)+0.5*sin(4*PI*${f}*t)*exp(-t*2)+0.25*sin(6*PI*${f}*t)*exp(-t*4)+0.12*sin(8*PI*${f}*1.001*t)*exp(-t*6))*exp(-t*1.3)+0.18*(random(20)-0.5)*exp(-t*220)`;
const pizz = (f) => `0.55*(sin(2*PI*${f}*t)+0.45*sin(4*PI*${f}*t)*exp(-t*9)+0.2*sin(6*PI*${f}*t)*exp(-t*15))*exp(-t*7)*min(1,t*400)`;
const bell = (f) => `0.3*sin(2*PI*${f / 2}*t)*exp(-t*0.7)+0.32*sin(2*PI*${f}*t)*exp(-t*1)+0.2*sin(2*PI*${f * 1.19}*t)*exp(-t*1.4)+0.14*sin(2*PI*${f * 1.5}*t)*exp(-t*1.9)+0.16*sin(2*PI*${f * 2}*t)*exp(-t*2.4)+0.07*sin(2*PI*${f * 2.52}*t)*exp(-t*3.5)+0.2*(random(23)-0.5)*exp(-t*150)`;
const knock = (f) => `0.85*sin(2*PI*${f}*t)*exp(-t*38)+0.45*sin(2*PI*${f * 2.71}*t)*exp(-t*60)+0.5*(random(21)-0.5)*exp(-t*160)`;
const tom = (f) => `0.95*sin(2*PI*(${f}*t-${f * 0.35}*t*t))*exp(-t*4.5)+0.3*(random(22)-0.5)*exp(-t*45)`;
const glass = (f) => `0.3*sin(2*PI*${f}*t)*exp(-t*2.6)+0.18*sin(2*PI*${f * 2.32}*t)*exp(-t*4.5)+0.1*sin(2*PI*${f * 4.25}*t)*exp(-t*8)+0.12*(random(27)-0.5)*exp(-t*400)`;
const trem = (f) => `min(1,t/0.5)*0.1*(${[1, 2, 3, 4, 5, 6].map((k) => `sin(2*PI*${f * k}*t)/${k}`).join('+')})*(0.6+0.4*sin(2*PI*12.5*t))`;
const chord = (freqs, w) => freqs.map((f, i) => `${w[i]}*(sin(2*PI*${f}*t)+0.35*sin(4*PI*${f}*1.002*t)*exp(-t*3)+0.15*sin(6*PI*${f}*t)*exp(-t*5))*exp(-t*0.9)`).join('+');
const pulse = (f) => `0.85*sin(2*PI*${f}*t*(1+0.5*exp(-t*35)))*exp(-t*6.5)+0.25*(random(4)-0.5)*exp(-t*90)`;
// The shared kit's expressions (cine-sounds.mjs), for Fork's panned copies.
const BASE = {
  boom: ['0.95*sin(2*PI*(60*t-15*t*t))*exp(-t*1.5)+0.5*(random(2)-0.5)*exp(-t*28)', 2.6, 'lowpass=f=320'],
  crack: ['(random(3)-0.5)*exp(-t*38)', 0.4, 'highpass=f=1800,lowpass=f=9000'],
  ring: ['0.25*sin(2*PI*523.25*t)*exp(-t*2.2)+0.16*sin(2*PI*1187*t)*exp(-t*3.4)+0.1*sin(2*PI*1993*t)*exp(-t*5)+0.07*sin(2*PI*2917*t)*exp(-t*7)', 2.4, ''],
  air: ['pow(sin(PI*t/0.45),2)*(random(9)-0.5)', 0.45, 'bandpass=f=1100:width_type=h:w=1400,lowpass=f=4000'],
  whoosh: ['pow(sin(PI*t/0.9),3)*(random(10)-0.5)*1.4', 0.9, 'bandpass=f=700:width_type=h:w=1200'],
  drone: [`0.16*(${harm(65.41, 8)}+${harm(98, 6, 0.004)}+${harm(130.81, 5, -0.003)})*(0.75+0.25*sin(2*PI*3.1*t))*min(1,t/1.2)`, 4.5, 'lowpass=f=650'],
  bowed: ['0.2*sin(2*PI*392*t+2*sin(2*PI*5.5*t))*min(1,t/0.8)*(0.6+0.4*sin(2*PI*0.7*t))+0.12*sin(2*PI*587.33*t*1.003)*min(1,t/1.2)', 4.5, 'lowpass=f=3000'],
};

/** Notes (Hz) by name, as the lab's N. */
export const N = { G1: 49, C2: 65.41, D2: 73.42, Eb2: 77.78, E2: 82.41, G2: 98, C3: 130.81, D3: 146.83, Eb3: 155.56, E3: 164.81, F3: 174.61, G3: 196, Bb3: 233.08, C4: 261.63, D4: 293.66, Eb4: 311.13, E4: 329.63, G4: 392, Bb4: 466.16, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, C6: 1046.5, D6: 1174.66, E6: 1318.5, G6: 1567.98, A6: 1760, C7: 2093 };
const PNO = ['C2', 'G2', 'C3', 'D3', 'Eb3', 'E3', 'F3', 'G3', 'Bb3', 'C4', 'D4', 'Eb4', 'E4', 'G4', 'Bb4', 'C5', 'D5', 'E5', 'G5'];
/** Reversed piano swells end on their mark: one file per length (s), the longest that fits is played. */
export const PNO_REV_SECONDS = [1, 1.5, 2, 3];
/** Fork's two roads: [name, pan (-1 left … 1 right), base]. */
const PANNED = [
  ['boom', -0.7], ['boom', 0.7], ['crack', -0.5], ['crack', 0.5], ['drone', -0.6], ['bowed', 0.6], ['ring', 0.4], ['air', -0.8], ['air', 0.8], ['whoosh', 0.6],
];
/** Fork's tuned pulses, alternating left and right (the lab's LOWS[2..11]). */
export const FORK_PULSES = [N.E2, N.G2, N.C3, N.D3, N.E3, N.G3, N.C4, N.D4, N.E4, N.G4];
export const panName = (name, pan) => `${name}-${pan < 0 ? 'l' : 'r'}${Math.round(Math.abs(pan) * 100)}`;

/** name (without the six- prefix) → [expression, seconds, filter, pan|null]. */
export const SIX = {
  ...Object.fromEntries(PNO.map((n) => [`pno${hz(N[n])}`, [pno(N[n]), 2.4, 'lowpass=f=2800,afade=t=out:st=2.0:d=0.4', null]])),
  ...Object.fromEntries(['C4', 'G3'].flatMap((n) => PNO_REV_SECONDS.map((d) => [`pnorev${hz(N[n])}-${Math.round(d * 10)}`, [pno(N[n]), d, 'lowpass=f=2800,areverse', null]]))),
  ...Object.fromEntries(['C2', 'G2', 'C3'].map((n) => [`pizz${hz(N[n])}`, [pizz(N[n]), 0.8, 'lowpass=f=2400', null]])),
  heart: ['0.95*sin(2*PI*50*t)*exp(-t*13)+0.75*sin(2*PI*45*(t-0.22))*exp(-(t-0.22)*13)*gte(t,0.22)', 0.9, 'lowpass=f=220', null],
  ...Object.fromEntries(['C2', 'G2', 'C3', 'C4', 'C5'].map((n) => [`bell${hz(N[n])}`, [bell(N[n]), 2.4, 'lowpass=f=5000,afade=t=out:st=1.9:d=0.5', null]])),
  ...Object.fromEntries(['G3', 'Bb3', 'C4', 'Eb4'].map((n) => [`knock${hz(N[n])}`, [knock(N[n]), 0.4, 'lowpass=f=3800,highpass=f=60', null]])),
  ...Object.fromEntries(['G1', 'C2', 'Eb2', 'G2', 'C3'].map((n) => [`tom${hz(N[n])}`, [tom(N[n]), 1.1, 'lowpass=f=900', null]])),
  tapestop: ['0.3*(sin(2*PI*130.81*(1-exp(-2.6*t))/2.6)+0.5*sin(4*PI*130.81*(1-exp(-2.6*t))/2.6)+0.3*sin(6*PI*196*(1-exp(-2.6*t))/2.6))*(1-t/1.1)', 1.1, 'lowpass=f=1800', null],
  crackle: ['(random(24)-0.5)*gt(random(25),0.9975)*5+0.035*(random(26)-0.5)', 4.5, 'highpass=f=700,lowpass=f=6500', null],
  shimmer: ['min(1,t/0.5)*exp(-t*0.55)*0.11*(sin(2*PI*523.25*t)+sin(2*PI*659.25*1.002*t)+sin(2*PI*783.99*0.999*t)+sin(2*PI*1046.5*t)+0.6*sin(2*PI*1318.5*1.003*t))', 3, 'lowpass=f=7000,afade=t=out:st=2.4:d=0.6', null],
  ...Object.fromEntries(['C6', 'D6', 'E6', 'G6', 'A6', 'C7'].map((n) => [`glass${hz(N[n])}`, [glass(N[n]), 1.8, 'highpass=f=300', null]])),
  ...Object.fromEntries([['C2', 4], ['C2', 2], ['C3', 4], ['C3', 2], ['C4', 2], ['G3', 2]].map(([n, d]) => [`trem${hz(N[n])}-${d}`, [trem(N[n]), d, 'lowpass=f=2600', null]])),
  chminor: [chord([N.C2, N.G2, N.C3, N.Eb3, N.G3], [0.4, 0.25, 0.22, 0.16, 0.12]), 2.6, 'afade=t=out:st=2.0:d=0.6', null],
  chmajor: [chord([N.C2, N.C3, N.E3, N.G3, N.C4], [0.38, 0.24, 0.18, 0.15, 0.12]), 2.6, 'afade=t=out:st=2.0:d=0.6', null],
  chpower: [chord([32.7, N.C2, N.G2, N.C3], [0.35, 0.4, 0.3, 0.2]), 2.6, 'afade=t=out:st=2.0:d=0.6', null],
  tock: ['0.6*(random(6)-0.5)*exp(-t*300)+0.35*sin(2*PI*783.99*t)*exp(-t*110)+0.3*sin(2*PI*98*t)*exp(-t*40)', 0.12, 'lowpass=f=3600,highpass=f=90', null],
  pulse262: [pulse(N.C4), 0.7, 'lowpass=f=2400', null],
  // Fork: the two roads in stereo.
  ...Object.fromEntries(PANNED.map(([b, p]) => [panName(b, p), [BASE[b][0], BASE[b][1], BASE[b][2], p]])),
  ...Object.fromEntries(FORK_PULSES.map((f, i) => { const p = i % 2 ? 0.7 : -0.7; return [panName(`pulse${hz(f)}`, p), [pulse(f), 0.7, 'lowpass=f=2400', p]]; })),
  [panName('chmajor', 0.35)]: [chord([N.C2, N.C3, N.E3, N.G3, N.C4], [0.38, 0.24, 0.18, 0.15, 0.12]), 2.6, 'afade=t=out:st=2.0:d=0.6', 0.35],
  [panName('shimmer', 0.5)]: ['min(1,t/0.5)*exp(-t*0.55)*0.11*(sin(2*PI*523.25*t)+sin(2*PI*659.25*1.002*t)+sin(2*PI*783.99*0.999*t)+sin(2*PI*1046.5*t)+0.6*sin(2*PI*1318.5*1.003*t))', 3, 'lowpass=f=7000,afade=t=out:st=2.4:d=0.6', 0.5],
  [panName('trem131-2', 0.5)]: [trem(N.C3), 2, 'lowpass=f=2600', 0.5],
  [panName('trem131-2', -0.6)]: [trem(N.C3), 2, 'lowpass=f=2600', -0.6],
  [panName('trem196-2', 0.6)]: [trem(N.G3), 2, 'lowpass=f=2600', 0.6],
};
/** Every file this module writes, as the scores name them (cine/six-<name>). */
export const SIX_NAMES = Object.keys(SIX).map((n) => `six-${n}`);

export function renderSix({ force = false } = {}) {
  fs.mkdirSync(CINE_DIR, { recursive: true });
  for (const [name, [expr, d, post, pan]] of Object.entries(SIX)) {
    const out = path.join(CINE_DIR, `six-${name}.mp3`);
    if (!force && fs.existsSync(out)) continue;
    // The lab's pan: each side's gain is min(1, 1 ∓ p).
    const af = [post, pan != null ? `pan=stereo|c0=${Math.min(1, 1 - pan).toFixed(2)}*c0|c1=${Math.min(1, 1 + pan).toFixed(2)}*c0` : ''].filter(Boolean).join(',');
    // Small on purpose (the cine folder's budget): 24 kHz, 32 kb/s mono, 40 kb/s for the panned pairs.
    const enc = pan != null ? ['-ac', '2', '-ar', '24000', '-b:a', '40k'] : ['-ac', '1', '-ar', '24000', '-b:a', '32k'];
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=exprs='${expr}':s=${SR}:d=${d}`, ...(af ? ['-af', af] : []), ...enc, '-c:a', 'libmp3lame', out]);
  }
  return SIX_NAMES;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(renderSix({ force: process.argv.includes('--force') }).length, 'sounds in', CINE_DIR);
