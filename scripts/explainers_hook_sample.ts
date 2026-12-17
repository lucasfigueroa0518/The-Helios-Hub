/**
 * Render a definition-hook sample (Explainers 5.0, iteration 4) from one reel's saved job folder:
 * the hook director scores frame 2's storyboard scene → the real frame builder rebuilds frame 2 with
 * the score in its message (the production agent, model and recipe, this checkout's kit) → sound, a
 * render of the picture alone (code measures where each moment happens), a render with the hook's
 * energy layer (hook.js) → the hook's sound (hook sound at 0, the frame's own events
 * with the hush before the peak, the swell and the peak's hit, the music dropping on the peak) → the
 * −13 LUFS master. Writes <out>/hook.mp4, score.json, score.md, sound.json, strip.jpg, build.log.
 *
 *   npx tsx --env-file=.env.local scripts/explainers_hook_sample.ts <job>/project --out <dir>
 *     [--score raw.json] [--model id] [--builder-model id] [--cap usd] [--no-build] [--seq n]
 *
 * Live calls: the director (one or two small cached calls) unless --score, and the frame builder
 * (an agent session, about $0.7 on Sonnet and $2.4 on Opus) unless --no-build. The spend is printed.
 * Unset ANTHROPIC_API_KEY/AUTH_TOKEN/BASE_URL from Claude Code's env first (the project key is
 * shadowed otherwise), and set HOOK_RUNTIME to a checkout's explainers/runtime/node_modules when this
 * one has no install.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { planHook, type HookFacts, type RawHookScore } from '@/lib/explainers/hook/planner';
import { HOOK_LIBRARY, hookGainDb, pickHook, readHookLibrary } from '@/lib/explainers/render/finish';
import { EXCLUDED_SKILL_FILES, EXPLAINERS_DIR, HYPERFRAMES_ENV, LINT_DIR, PROJECT_INSTRUCTIONS, RECIPE_PATH, RETIRED_RECIPE_FILES, SKILL_OVERRIDES_DIR, VENDORED_SKILLS, WORLD_KIT_DIR, writeKitReference } from '@/lib/explainers/render/workspace';
import { builderMessage, dispatchHead } from '@/lib/explainers/render/build';
import { frameWorkerForLook, runAgentSession, storyboardLooks, type AgentQuery } from '@/lib/explainers/render/agent';
import { SpendMeter } from '@/lib/explainers/render/meter';
import { DEFAULT_SETTINGS } from '@/lib/explainers/settings';
import { masterLoudness } from '@/lib/reels/loudness';
import { priceAnthropicMessages } from '@/lib/anthropic-pricing';
import { resolveScore, scoreMarkdown, scoreModule, scoreSound } from '../explainers/world-kit/hook-plan.mjs';
import { KINDS, findSfx, loadCatalog, REF_PEAK_DB } from '../explainers/world-kit/sound.mjs';
import { loadVoiceScreen, soundVoiceFree } from '../explainers/design/sfx/voice-screen.mjs';
import { SFX_DIR } from '../explainers/design/sfx/library.mjs';
import { measureSpots } from '@/lib/explainers/hook/spots';

const ID = '02-define';
/** The pinned HyperFrames runtime and agent SDK: this checkout's, or HOOK_RUNTIME (a worktree without its own install). */
const RUNTIME = process.env.HOOK_RUNTIME ?? path.join(EXPLAINERS_DIR, 'runtime', 'node_modules');
const HF_BIN = path.join(RUNTIME, '.bin', 'hyperframes');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const run = (cmd: string, args: string[], o: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 2).join(' ')} exited ${r.status}: ${(r.stderr || r.stdout || '').slice(-800)}`);
  return r;
};
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const copy = (from: string, to: string, filter?: (src: string) => boolean) => fs.cpSync(from, to, { recursive: true, dereference: true, filter: filter ?? (() => true) });

(async () => {
  const saved = path.resolve(process.argv[2]!);
  const out = path.resolve(arg('--out') ?? path.join(saved, '..', 'hook-sample'));
  fs.mkdirSync(out, { recursive: true });
  let usd = 0;

  // ── the facts ────────────────────────────────────────────────────────────────────────────
  const meta = JSON.parse(fs.readFileSync(path.join(saved, 'audio_meta.json'), 'utf8'));
  const v = meta.voices.find((x: { frame: number }) => x.frame === 2);
  const words = v.words.map((w: { text: string; start: number; end: number }) => ({ text: w.text, start: w.start, end: w.end }));
  const board = fs.readFileSync(path.join(saved, 'STORYBOARD.md'), 'utf8');
  const block = /## Frame 2[\s\S]*?(?=## Frame 3)/.exec(board)?.[0] ?? '';
  const dur = Number(/duration:\s*([\d.]+)s/.exec(block)?.[1] ?? v.duration_s + 0.15);
  const term = (/^term:\s*(.+)$/m.exec(board)?.[1] ?? '').trim();
  const line = /voiceover:\s*"([^"]+)"/.exec(block)?.[1] ?? words.map((w: { text: string }) => w.text).join(' ');
  const frameBrief = block.split('\n').filter((l) => /^\s*-\s*(scene|shots|ground|look)|^\s{2,}-/.test(l)).join('\n');
  const facts: HookFacts = { term, line, words, frameBrief, dur };

  // ── the score ────────────────────────────────────────────────────────────────────────────
  let raw: RawHookScore;
  if (arg('--score')) raw = JSON.parse(fs.readFileSync(arg('--score')!, 'utf8'));
  else {
    const model = arg('--model') ?? 'claude-opus-5-5';
    const { score, messages, problems } = await planHook(facts, model);
    raw = score;
    for (const m of messages) {
      const c = Number(priceAnthropicMessages([m] as never, { modelId: model }).costUsd) || 0;
      usd += c;
      console.log(`director: ${model}, in ${m.usage.input_tokens} (+${m.usage.cache_read_input_tokens ?? 0} cached, +${m.usage.cache_creation_input_tokens ?? 0} written), out ${m.usage.output_tokens}, ~$${c.toFixed(4)}`);
    }
    if (problems.length) console.log(`score problems left after the fix: ${problems.join(' | ')}`);
  }
  fs.writeFileSync(path.join(out, 'raw-score.json'), JSON.stringify(raw, null, 1));
  const { score, problems } = resolveScore(raw, { words, dur });
  fs.writeFileSync(path.join(out, 'score.json'), JSON.stringify(score, null, 1));
  fs.writeFileSync(path.join(out, 'score.md'), `${scoreMarkdown(score)}\n`);
  console.log(scoreMarkdown(score));
  if (problems.length) console.log(`PROBLEMS: ${problems.join(' | ')}`);
  if (process.argv.includes('--score-only')) process.exit(0);

  // ── the job folder: the saved project with this checkout's kit, skills and recipe ─────────────
  const jobDir = path.join(out, 'job');
  const p = path.join(jobDir, 'project');
  const home = path.join(jobDir, 'home');
  const tmp = path.join(jobDir, 'tmp');
  const build = !process.argv.includes('--no-build');
  if (build || !fs.existsSync(path.join(p, 'assets', 'frames', `${ID}.js`))) {
    fs.rmSync(jobDir, { recursive: true, force: true });
    for (const d of [p, home, tmp]) fs.mkdirSync(d, { recursive: true });
    const skip = new Set(['renders', 'snapshots', 'node_modules', '.claude', path.join('assets', 'sfx-library'), path.join('assets', 'kit')].map((d) => path.join(saved, d)));
    skip.add(path.join(saved, LINT_DIR, 'world-kit'));
    // a saved project can hold links into the VM's folders: copy only what resolves here
    copy(saved, p, (src) => !skip.has(src) && fs.existsSync(src));
    copy(WORLD_KIT_DIR, path.join(p, 'assets', 'kit'));
    writeKitReference(path.join(p, 'assets', 'kit'));
    fs.rmSync(path.join(p, LINT_DIR, 'world-kit'), { recursive: true, force: true });
    copy(WORLD_KIT_DIR, path.join(p, LINT_DIR, 'world-kit'));
    const skills = path.join(p, '.claude', 'skills');
    for (const name of VENDORED_SKILLS) copy(path.join(EXPLAINERS_DIR, 'hyperframes-skills', name), path.join(skills, name), (src) => !/\.test\.mjs$/.test(src));
    copy(SKILL_OVERRIDES_DIR, skills);
    for (const file of EXCLUDED_SKILL_FILES) fs.rmSync(path.join(skills, file), { force: true });
    copy(path.join(EXPLAINERS_DIR, 'director'), path.join(skills, 'helios-explainer-director'));
    const retired = new Set(RETIRED_RECIPE_FILES.map((f) => path.join(EXPLAINERS_DIR, 'recipe', f)));
    copy(path.join(EXPLAINERS_DIR, 'recipe'), path.join(p, RECIPE_PATH), (src) => !retired.has(src));
    fs.copyFileSync(path.join(EXPLAINERS_DIR, 'frame-presets', 'helios', 'FRAME.md'), path.join(p, 'frame.md'));
    for (const file of ['CLAUDE.md', 'AGENTS.md']) fs.writeFileSync(path.join(p, file), PROJECT_INSTRUCTIONS);
    fs.symlinkSync(RUNTIME, path.join(p, 'node_modules'), 'dir');
    fs.symlinkSync(SFX_DIR, path.join(p, 'assets', 'sfx-library'), 'dir');
  }
  if (!build) { // a reused job takes this checkout's kit (the hook layer may have changed since)
    fs.rmSync(path.join(p, 'assets', 'kit'), { recursive: true, force: true });
    copy(WORLD_KIT_DIR, path.join(p, 'assets', 'kit'));
    writeKitReference(path.join(p, 'assets', 'kit'));
  }
  fs.writeFileSync(path.join(p, 'assets', 'frames', `${ID}.score.md`), `${scoreMarkdown(score)}\n`);
  const scoreJs = path.join(p, 'assets', 'frames', `${ID}.score.js`);
  fs.rmSync(scoreJs, { force: true });

  // ── the frame builder ────────────────────────────────────────────────────────────────────
  if (build) {
    const old = path.join(out, 'old-frame');
    fs.mkdirSync(old, { recursive: true });
    for (const f of fs.readdirSync(path.join(p, 'assets', 'frames'))) {
      if (f.startsWith(`${ID}.`) && !f.includes('.score.')) fs.renameSync(path.join(p, 'assets', 'frames', f), path.join(old, f));
    }
    const look = storyboardLooks(board).get(2) ?? 'mechanism';
    const agent = frameWorkerForLook(look);
    const s = DEFAULT_SETTINGS;
    const model = arg('--builder-model') ?? (agent === 'frame-worker-tech' ? s.tech_frame_worker_model : s.frame_worker_model);
    const sdk = (await import(pathToFileURL(path.join(RUNTIME, '@anthropic-ai', 'claude-agent-sdk', 'sdk.mjs')).href)) as { query: AgentQuery };
    const transcript = fs.createWriteStream(path.join(out, 'build.jsonl'));
    const cap = Number(arg('--cap') ?? 4);
    console.log(`building ${ID}: ${agent} on ${model} (cap $${cap})`);
    const r = await runAgentSession({
      query: sdk.query,
      prompt: `${dispatchHead(p, agent)}${builderMessage(p, ID)}`,
      projectDir: p,
      homeDir: home,
      tmpDir: tmp,
      model,
      mainAgent: agent,
      frameWorkerModel: model,
      techFrameWorkerModel: model,
      sceneBuilderModel: s.scene_builder_model,
      pictureCheckModel: s.picture_check_model,
      readerModel: s.reader_model,
      meter: new SpendMeter(cap, 0),
      secrets: { anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? '', heygenApiKey: '', voiceId: '' },
      voiceLocked: true,
      log: (entry) => transcript.write(`${JSON.stringify(entry)}\n`),
    });
    transcript.end();
    usd += r.totalCostUsd;
    fs.writeFileSync(path.join(out, 'build.log'), `${r.subtype} error=${r.isError} capped=${r.capped} $${r.totalCostUsd.toFixed(3)}\n${r.errors.join('\n')}\n\n${r.lastText}\n`);
    console.log(`builder: ${r.subtype}${r.isError ? ' (error)' : ''}${r.capped ? ' (capped)' : ''}, $${r.totalCostUsd.toFixed(3)}`);
    if (!fs.existsSync(path.join(p, 'assets', 'frames', `${ID}.js`))) throw new Error(`the builder wrote no ${ID}.js (see ${out}/build.log)`);
  }

  // ── the frame's sound, then two one-frame renders: the builder's picture alone (code measures where
  // each moment happens on screen), then with the hook layer ─────────────────────────────────────────
  const env = { ...process.env, ...HYPERFRAMES_ENV };
  run('node', ['assets/kit/sound.mjs'], { cwd: p, env });
  const index = fs.readFileSync(path.join(saved, 'index.html'), 'utf8');
  const start = Number(/id="el-02-define"[^>]*data-start="([\d.]+)"/.exec(index.replace(/\n/g, ' '))?.[1] ?? 0);
  const head = index.slice(0, index.indexOf('<body>'));
  fs.writeFileSync(path.join(p, 'index.html'), `${head}<body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${dur}" data-width="1080" data-height="1920">
      <div id="el-${ID}" class="scene" data-composition-id="${ID}" data-composition-src="compositions/frames/${ID}.html" data-start="0" data-duration="${dur}" data-track-index="1"></div>
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`);
  const silent = path.join(p, 'renders', 'video.mp4');
  fs.mkdirSync(path.dirname(silent), { recursive: true });
  const render = (file: string) => run(HF_BIN, ['render', '--quality', 'high', '--workers', 'auto', '--output', file], { cwd: p, env });
  run('node', ['assets/kit/mount.mjs'], { cwd: p, env });
  render('renders/picture.mp4');
  const spots = measureSpots(path.join(p, 'renders', 'picture.mp4'), score.moments.map((m: { t: number }) => m.t), dur);
  const frameEvents = (() => { try { return JSON.parse(fs.readFileSync(path.join(p, 'assets', 'frames', `${ID}.events.json`), 'utf8')); } catch { return []; } })();
  const beats = scoreSound(score, { builder: frameEvents, words }).events.filter((e: { kind: string }) => e.kind === 'tick').map((e: { t: number }) => e.t);
  fs.writeFileSync(scoreJs, scoreModule(score, spots, beats));
  fs.writeFileSync(path.join(out, 'spots.json'), JSON.stringify(spots));
  run('node', ['assets/kit/mount.mjs'], { cwd: p, env });
  render('renders/video.mp4');
  fs.copyFileSync(path.join(p, 'renders', 'picture.mp4'), path.join(out, 'picture.mp4'));

  // ── the sound ────────────────────────────────────────────────────────────────────────────
  const builderEvents = (() => { try { return JSON.parse(fs.readFileSync(path.join(p, 'assets', 'frames', `${ID}.events.json`), 'utf8')); } catch { return []; } })();
  const { events, hush, music } = scoreSound(score, { builder: builderEvents, words });
  const catalog = loadCatalog(SFX_DIR) as Array<{ id: string; file: string; tags: string[]; duration: number; group: string; peakDb?: number }>;
  const screen = loadVoiceScreen();
  const clean = catalog.filter((x) => soundVoiceFree(screen, x.file));
  const hook = pickHook(readHookLibrary(), arg('--seq') != null ? Number(arg('--seq')) : null, term);
  const inputs: string[] = [];
  const chains: string[] = [];
  const labels: string[] = [];
  const add = (file: string, chain: string) => { inputs.push('-i', file); const i = inputs.length / 2 - 1; chains.push(`[${i}:a]${chain}[a${i}]`); labels.push(`[a${i}]`); };
  const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -60);
  // the voice, from 0, with a presence lift
  add(path.join(saved, 'assets', 'voice', '02.wav'), 'highpass=f=80,equalizer=f=3200:t=q:w=1.2:g=3,aformat=channel_layouts=stereo');
  // the frame's own events (the builder's), hushed in the breath before the peak
  const evWav = path.join(p, 'assets', 'sfx', 'events.wav');
  if (fs.existsSync(evWav)) {
    const hushF = hush ? `,volume=enable='between(t,${hush.from},${(hush.to - 0.01).toFixed(3)})':volume=0` : '';
    add(evWav, `atrim=start=${start}:duration=${dur},asetpts=PTS-STARTPTS,volume=0.9${hushF},aformat=channel_layouts=stereo`);
  }
  // the hook sound at 0.00 (the approved rotating library)
  if (hook) for (const f of hook.files) { const file = path.isAbsolute(f) ? f : path.join(path.dirname(HOOK_LIBRARY), f); add(file, `volume=${hookGainDb(file).toFixed(2)}dB,volume=-3dB,aformat=channel_layouts=stereo`); }
  const resolved: unknown[] = [];
  events.forEach((e: { t: number; kind: string; what?: string; gain?: number; dur?: number }, n: number) => {
    if (e.kind === 'hook') return;
    const k = (KINDS as Record<string, { all: string[]; any: string[]; not?: string[]; gain: number }>)[e.kind === 'swell' ? 'whoosh' : e.kind];
    const pick = e.kind === 'swell'
      ? findSfx(clean, { all: ['whoosh'], any: ['long', 'big'], minDur: 0.8, seed: n })
      : k ? findSfx(clean, { all: k.all, any: [...k.any, ...(/heavy/.test(e.what ?? '') ? ['heavy'] : [])], not: k.not, seed: n }) : null;
    if (!pick) { resolved.push({ ...e, file: null }); return; }
    const g = REF_PEAK_DB - (pick.peakDb ?? -6) + db((k?.gain ?? 0.6) * (e.gain ?? 1)) + 2;
    const ms = Math.max(0, Math.round(e.t * 1000));
    const chain = e.kind === 'swell' ? `atrim=0:${(e.dur ?? 0.9).toFixed(2)},areverse,afade=t=in:d=0.5,volume=${g.toFixed(2)}dB` : `volume=${g.toFixed(2)}dB`;
    add(path.join(SFX_DIR, pick.file), `${chain},aformat=channel_layouts=stereo,adelay=${ms}|${ms}`);
    resolved.push({ ...e, file: pick.file });
  });
  // the music: silent until the peak, then in from a downbeat
  const bgm = path.join(saved, meta.bgm?.path ?? 'assets/bgm/track.mp3');
  let musicFrom = 0;
  if (fs.existsSync(bgm)) {
    musicFrom = downbeat(bgm);
    const gain = bedGain(loudness(bgm) ?? -16) + 4;
    const ms = Math.round(music.drop * 1000);
    add(bgm, `atrim=start=${musicFrom.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.012,volume=${gain.toFixed(2)}dB,aformat=channel_layouts=stereo,adelay=${ms}|${ms}`);
  }
  fs.writeFileSync(path.join(out, 'sound.json'), JSON.stringify({ hook: hook?.id ?? null, musicFrom, hush, events: resolved }, null, 1));
  const mix = path.join(out, 'mix.wav');
  const filter = `${chains.join(';')};${labels.join('')}amix=inputs=${labels.length}:normalize=0:duration=longest,atrim=0:${dur},afade=t=out:st=${(dur - 0.15).toFixed(3)}:d=0.15,alimiter=limit=0.95[m]`;
  run('ffmpeg', ['-hide_banner', '-y', ...inputs, '-filter_complex', filter, '-map', '[m]', '-ar', '48000', mix]);
  const final = path.join(out, 'hook.mp4');
  run('ffmpeg', ['-hide_banner', '-y', '-i', silent, '-i', mix, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', final]);
  masterLoudness(final, {});
  run('ffmpeg', ['-hide_banner', '-y', '-i', final, '-vf', `fps=8/${dur},scale=216:-1,tile=8x1`, '-frames:v', '1', path.join(out, 'strip.jpg')]);
  console.log(`done ${final} (spend ~$${r3(usd)})`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

/** A file's integrated loudness (LUFS), or null. (music.mjs has the same; it runs a CLI on import.) */
function loudness(file: string): number | null {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /Integrated loudness:\s*I:\s*(-?[\d.]+)\s*LUFS/.exec(String(r.stderr));
  return m ? Number(m[1]) : null;
}
/** The bed's gain to music.mjs's BED_LUFS (−16.5), within its limits (+6 / −15 dB). */
function bedGain(lufs: number): number { return Math.max(-15, Math.min(6, -16.5 - lufs)); }

/** The start (s) of the strongest onset in the track's first 12 s: a downbeat to drop the music on. */
function downbeat(file: string): number {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-v', 'error', '-i', file, '-t', '12', '-ac', '1', '-ar', '8000', '-af', 'highpass=f=40,lowpass=f=200', '-f', 'f32le', '-'], { maxBuffer: 1 << 26 });
  const buf = r.stdout as Buffer;
  if (!buf?.length) return 0;
  const x = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
  const hop = 80; // 10 ms
  const env: number[] = [];
  for (let i = 0; i + hop <= x.length; i += hop) { let s = 0; for (let j = i; j < i + hop; j++) s += x[j]! * x[j]!; env.push(Math.sqrt(s / hop)); }
  let best = 0, at = 0;
  for (let i = 50; i < env.length - 1; i++) { const rise = env[i]! - Math.max(env[i - 1]!, env[i - 2] ?? 0); if (rise > best) { best = rise; at = i; } }
  return Math.max(0, (at - 1) * 0.01);
}
