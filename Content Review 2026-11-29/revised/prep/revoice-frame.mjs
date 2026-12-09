// One HeyGen TTS take for ONE frame of a copied render project (the only paid step; est. < $0.05, one call).
//   HEYGEN_API_KEY=... node revoice-frame.mjs <projectDir> <frame> [tempo=1.12] [voiceId=0c5d4cff5cfc429586c33c9ae8a112e7]
// Reads the frame's text from SCRIPT.md, writes assets/voice/NN.wav + its words into audio_meta.json (same as voice.ts
// revoiceFrames), drops assets/voice/orig/NN.wav, then re-runs sync-durations and pace (local).
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const [proj, frameArg, tempoArg, voiceArg] = process.argv.slice(2);
const frame = Number(frameArg); const tempo = Number(tempoArg ?? 1.12); const voice = voiceArg ?? '0c5d4cff5cfc429586c33c9ae8a112e7';
if (!proj || !frame || !process.env.HEYGEN_API_KEY) { console.error('usage: HEYGEN_API_KEY=.. node revoice-frame.mjs <projectDir> <frame> [tempo] [voiceId]'); process.exit(2); }
const pad = String(frame).padStart(2, '0');
const md = fs.readFileSync(path.join(proj, 'SCRIPT.md'), 'utf8').split('\n');
let on = false; const text = [];
for (const l of md) { const h = /^#{2,3}\s+.*?\(frame\s+(\d+)\)/i.exec(l); if (h) { on = Number(h[1]) === frame; continue; } if (/^#{1,3}\s/.test(l)) on = false; if (on && /^( {4}|\t)/.test(l)) text.push(l.trim()); }
if (!text.length) throw new Error(`no text for frame ${frame}`);
const local = path.join(proj, '.claude', 'skills', 'faceless-explainer', 'scripts');
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../explainers/hyperframes-skills/faceless-explainer/scripts');
const scripts = fs.existsSync(path.join(local, 'audio.mjs')) ? local : repo;
const tts = path.join(scripts, '..', '..', 'media-use', 'audio', 'scripts', 'heygen-tts.mjs');
const take = path.join('assets', 'voice', 'take'); fs.mkdirSync(path.join(proj, take), { recursive: true });
const base = path.join(take, `frame-${pad}`); fs.writeFileSync(path.join(proj, `${base}.txt`), `${text.join(' ')}\n`);
const run = (cmd, args) => execFileSync(cmd, args, { cwd: proj, stdio: 'inherit', env: { ...process.env, HELIOS_VOICE_ID: voice } });
run(process.execPath, [tts, `${base}.txt`, '-o', `${base}.raw.wav`, '--words', `${base}.words.json`, '--voice', voice]);
const out = path.join('assets', 'voice', `${pad}.wav`);
run('ffmpeg', ['-v', 'error', '-y', '-i', `${base}.raw.wav`, '-af', `atempo=${tempo}`, out]);
const words = JSON.parse(fs.readFileSync(path.join(proj, `${base}.words.json`), 'utf8')).map((w) => ({ ...w, start: Math.round((w.start / tempo) * 1000) / 1000, end: Math.round((w.end / tempo) * 1000) / 1000 }));
const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { cwd: proj }).toString().trim());
const metaFile = path.join(proj, 'audio_meta.json'); const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
meta.voices = (meta.voices ?? []).filter((v) => Number(v.frame) !== frame).concat([{ frame, path: out, duration_s: Math.round(dur * 1000) / 1000, words }]).sort((a, b) => a.frame - b.frame);
fs.writeFileSync(metaFile, `${JSON.stringify(meta, null, 2)}\n`);
fs.rmSync(path.join(proj, 'assets', 'voice', 'orig', `${pad}.wav`), { force: true });
run(process.execPath, [path.join(scripts, 'audio.mjs'), 'sync-durations', '--audio-meta', './audio_meta.json', '--storyboard', './STORYBOARD.md']);
run(process.execPath, ['assets/kit/pace.mjs']);
console.log(`frame ${frame} re-voiced: ${dur.toFixed(2)} s`);
