/**
 * What a remaster (scripts/explainers_remaster.ts) may start from: a saved project folder that still makes
 * the posted reel. Two folders do not, and a remaster of either one is not the posted reel:
 *
 *  - a folder marked `.not-the-posted-folder` (the revisions kit's NOT_POSTED_MARK): an Undo put the post
 *    back but its copy from before the revision was gone, so the folder still holds the undone work
 *    (b0b562f6, 2026-12-17: its undone revision had moved frame 6 to the light `room` ground while the
 *    storyboard and the post kept the dark stage, so the remaster drew it light under light captions);
 *  - a frame whose module draws another ground than its storyboard row (the check try.mjs makes before a
 *    frame ships): the caption skin and the energy layer follow the storyboard's ground, so white captions
 *    land on a light frame, or dark ones on the stage.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';


/** The revisions kit's mark on a working folder that no longer makes the posted video. */
export const NOT_POSTED_MARK = '.not-the-posted-folder';

/** Why `projectDir` cannot be remastered as the posted reel; empty when it can. */
export async function remasterSourceProblems(projectDir: string): Promise<string[]> {
  const problems: string[] = [];
  // loaded on use: try.mjs has a top-level await (and registers the CDN stub frame modules need to load in node)
  const { projectFrames } = (await import('../../explainers/world-kit/frames.mjs')) as { projectFrames: (root: string) => { id?: string; fields?: Record<string, string> }[] };
  const { resolveGround } = (await import('../../explainers/world-kit/try.mjs')) as { resolveGround: (name: unknown) => string | null };
  if (fs.existsSync(path.join(projectDir, NOT_POSTED_MARK))) {
    problems.push(`${NOT_POSTED_MARK}: this folder still holds a revision that was undone, so it no longer makes the posted video`);
  }
  for (const f of projectFrames(projectDir)) {
    if (!f.id) continue;
    const file = path.join(projectDir, 'assets', 'frames', `${f.id}.js`);
    if (!fs.existsSync(file)) continue;
    let scene: { ground?: string } | undefined;
    try {
      scene = (await import(pathToFileURL(file).href)).default;
    } catch (e) {
      problems.push(`${f.id}.js failed to load: ${(e as Error)?.message ?? e}`);
      continue;
    }
    const planned = (f.fields?.ground ?? '').trim().toLowerCase() || 'paper';
    const drawn = scene?.ground ?? 'paper';
    if (resolveGround(drawn) !== resolveGround(planned)) {
      problems.push(`${f.id}.js draws ground "${drawn}" but the storyboard says "${planned}" (captions and the layer follow the storyboard)`);
    }
  }
  return problems;
}
