/**
 * G4: one AI Drama reel rebuilt beyond its caption, in its kept working folder, with the production's own render
 * steps (lib/reel-ai-drama/production/run.ts → render): the project files from the newest script, plan and pictures →
 * the voice for changed lines only → pace → the frames compiled from their blueprints (custom pieces added) →
 * assemble (music and sound placed from sound_cues.json) → render → contact sheet. The new video and sheet are stored
 * under NEW keys (`video.rev<id>.mp4`) and the job is pointed at them by added rows; nothing is overwritten or deleted.
 *
 * No model is called here except through the injected voice (HeyGen); compile, assemble and render are code.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { Queryable } from '@/lib/explainers/db';
import type { CompileInput } from '@/lib/reel-ai-drama/render/compile';
import type { DirectorPlan, Touches, VisualsInventory, WriterDraft } from '@/lib/reel-ai-drama/types';

import { setBlockField } from '../explainers/files';
import type { RenderPlan, Scene, VideoRecipe } from '../explainers/video-core';
import { parseFrames } from '@/explainers/world-kit/frames.mjs';

import { addVideo, readRows, type Pointer } from './files';

export type DramaSteps = {
  writeProjectFiles(projectDir: string, input: { draft: WriterDraft; plan: DirectorPlan; inventory: VisualsInventory }): unknown;
  /** Voice only these frames (HeyGen, one take each), then put the written spelling back. */
  voice(input: { projectDir: string; frames: number[]; recipe: VideoRecipe }): Promise<{ usd: number; notes: string[] }>;
  /** Word times → frame lengths → tightened silences (sync-durations, pace.mjs). */
  repace(projectDir: string): Promise<void>;
  compileReel(input: CompileInput): Promise<{ ok?: boolean; problems?: string[] } | unknown>;
  assembleProject(projectDir: string): Promise<{ ok: boolean; problems: string[] }>;
  /** Render to a NEW local file (the old one is moved aside, kept). */
  renderVideo(projectDir: string): Promise<string>;
  contactSheet(projectDir: string, video: string): Promise<string>;
  store(key: string, localPath: string): Promise<{ storagePath: string; bytes: number; location?: 'local' | 'bucket' }>;
  newId(): string;
};

export const TOUCHES = path.join('assets', 'touches.json');

/** Custom pieces from `design` join the touches file the compiler reads (kept as they were otherwise). */
export function withCustomPieces(projectDir: string, recipe: VideoRecipe): Touches {
  const file = path.join(projectDir, TOUCHES);
  let t: Touches = { touches: [], custom: [] };
  try {
    t = JSON.parse(fs.readFileSync(file, 'utf8')) as Touches;
  } catch {
    /* none yet */
  }
  const ours = new Set(recipe.scenes.map((s) => `rev-${s.id}`));
  const custom = (t.custom ?? []).filter((c) => !ours.has(c.id));
  for (const s of recipe.scenes) {
    // A hand-edited frame's code is its whole module, mounted after the compile (mountHandEdited), not a piece in it.
    if (!s.custom_html || s.hand_edited) continue;
    custom.push({ id: `rev-${s.id}`, frame: s.number, why: s.design_brief ?? 'a custom piece asked for in a revision', aspect: 1, min_width: 480, on: '', code: s.custom_html });
  }
  const next: Touches = { ...t, touches: t.touches ?? [], custom };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(next, null, 1)}\n`);
  return next;
}

/** The file id of a frame's module (assets/frames/<id>.js): its storyboard id, else the compiled file of its number, else the scene id. */
export function dramaModuleId(projectDir: string, scene: Pick<Scene, 'id' | 'number'>): string {
  try {
    const hit = (parseFrames(fs.readFileSync(path.join(projectDir, 'STORYBOARD.md'), 'utf8')) as { number: number; id: string }[]).find((f) => f.number === scene.number);
    if (hit?.id) return hit.id;
  } catch {
    /* no storyboard */
  }
  const prefix = `${String(scene.number).padStart(2, '0')}-`;
  try {
    const file = fs.readdirSync(path.join(projectDir, 'assets', 'frames')).find((f) => f.startsWith(prefix) && f.endsWith('.js'));
    if (file) return file.slice(0, -3);
  } catch {
    /* no frames yet */
  }
  return scene.id;
}

/** Hand-edited frames (edit_html): their own module goes over the compiled one, so the compile never redraws them. */
export function mountHandEdited(projectDir: string, recipe: VideoRecipe): string[] {
  const out: string[] = [];
  for (const s of recipe.scenes) {
    if (!s.hand_edited || !s.custom_html) continue;
    const file = path.join(projectDir, 'assets', 'frames', `${dramaModuleId(projectDir, s)}.js`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, s.custom_html);
    out.push(s.id);
  }
  return out;
}

/** Hand-set holds after the pace (STORYBOARD.md `- hold:`). */
function applyHolds(projectDir: string, recipe: VideoRecipe): void {
  const file = path.join(projectDir, 'STORYBOARD.md');
  if (!fs.existsSync(file)) return;
  let text = fs.readFileSync(file, 'utf8');
  for (const s of recipe.scenes) {
    if (!s.hold_ms) continue;
    const re = new RegExp(`^##\\s+Frame\\s+${s.number}\\b[\\s\\S]*?(?=^##\\s|$(?![\\s\\S]))`, 'm');
    const block = re.exec(text)?.[0];
    if (block) text = text.replace(block, setBlockField(block, 'hold', `${Math.round(s.hold_ms / 10) / 100}s`));
  }
  fs.writeFileSync(file, text);
}

export async function rebuildReel(
  deps: DramaSteps,
  db: Queryable,
  job: { id: string },
  projectDir: string,
  recipe: VideoRecipe,
  plan: RenderPlan,
): Promise<{ ran: string[]; notes: string[]; usd: number; video: Pointer | null; sheet: Pointer | null }> {
  const ran: string[] = [];
  const notes: string[] = [];
  let usd = 0;
  const has = (s: string) => plan.steps.includes(s as never);
  const rows = await readRows(db, job.id);
  if (!rows.draft || !rows.plan || !rows.inventory) throw new Error('the reel’s script, plan or pictures are missing, so it cannot be rebuilt');

  await deps.writeProjectFiles(projectDir, { draft: rows.draft, plan: rows.plan, inventory: rows.inventory });
  ran.push('project files');
  if (has('voice') && plan.voiceLines.length) {
    const frames = [...new Set(plan.voiceLines.map((id) => recipe.scenes.find((s) => s.lines.some((l) => l.id === id))?.number).filter((n): n is number => n != null))];
    const v = await deps.voice({ projectDir, frames, recipe });
    usd += v.usd;
    notes.push(...v.notes);
    ran.push(`voice ${frames.join(', ')}`);
  }
  // The project files rewrite the storyboard's lengths: the pace always runs again from the voice made.
  await deps.repace(projectDir);
  applyHolds(projectDir, recipe);
  ran.push('pace');
  const touches = withCustomPieces(projectDir, recipe);
  await deps.compileReel({ plan: rows.plan, inventory: rows.inventory, projectDir, touches });
  ran.push('compile');
  const mounted = mountHandEdited(projectDir, recipe);
  if (mounted.length) ran.push(`hand-edited ${mounted.join(', ')}`);
  const asm = await deps.assembleProject(projectDir);
  ran.push('assemble');
  if (!asm.ok) throw new Error(`the reel could not be assembled: ${asm.problems.join('; ') || 'unknown'}`);
  let video: Pointer | null = null;
  let sheet: Pointer | null = null;
  if (has('video')) {
    const local = await deps.renderVideo(projectDir);
    ran.push('render');
    const id = deps.newId();
    const prefix = `reel-ai-drama/jobs/${job.id}`;
    const v = await deps.store(`${prefix}/video.rev${id}.mp4`, local);
    video = { path: v.storagePath, bytes: v.bytes, location: v.location ?? 'local' };
    const cs = await deps.contactSheet(projectDir, local).catch(() => null);
    if (cs) {
      const s = await deps.store(`${prefix}/contact-sheet.rev${id}.jpg`, cs);
      sheet = { path: s.storagePath, bytes: s.bytes, location: s.location ?? 'local' };
    }
    if (!(await addVideo(db, job.id, video, sheet))) throw new Error('the reel started posting while it was being made again, so the new video was kept aside and not used');
  }
  return { ran, notes, usd, video, sheet };
}
