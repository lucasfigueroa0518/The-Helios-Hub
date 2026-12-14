/**
 * The HTML store of the two video kits (Explainers, AI Drama): what edit_html edits in a reel is a scene's module,
 * assets/frames/<id>.js in the job's working folder (default export { ground, draw(t) }, draw returning one SVG
 * string), the code the composition mounts. Language 'scene-module'; there are no media placeholders.
 *
 *   htmlOf   the scene's own code when it has some (custom_html), else its module from the working folder.
 *   save     stores the code as the scene's custom_html and marks it hand-edited (the recipe's sidecar keeps the
 *            mark, so the snapshot holds it and Undo takes it off). Render mounts that code as it is: Explainers
 *            write it to assets/frames/<id>.js and run mount.mjs (files.ts runSteps), Drama write it over the
 *            compiled module (reel-ai-drama/rebuild.ts). The paid scene rebuild never runs for it.
 *
 * Without the working folder (kept FINISHED_KEEP_DAYS = 7 after delivery) htmlOf is a failed step, never a throw.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { HtmlStore, KitCtx, ToolResult, Touched } from '../../kit';
import { adapterElementOf, clone, commit, failed, moduleText, normPath, notFound, recipeOf, type TypeAdapter } from '../../toolbox';
import { applyAt, sceneOf, type Scene, type VideoRecipe, type VideoRules } from './video-core';

/** What htmlOf answers when the working folder is gone. */
export const MODULE_FOLDER_GONE = 'this scene can’t be edited: its working files are gone, so take another route';

/** The shape every scene module keeps, for the designer (with the type's own design system). */
export const SCENE_MODULE_CONTRACT = [
  'A scene is one ES module (assets/frames/<id>.js), mounted by the reel’s composition. Keep its shape:',
  '- Its default export is { ground, draw(t) }: draw is a pure function of the frame time t (seconds) that returns one SVG string, the whole frame at 1080x1920.',
  '- It imports only from the reel’s own folder (../kit/…, ./…): no web addresses, no fetch, no dynamic import, no clock, no randomness.',
  '- Words on screen are plain strings in the code; numbers and names come from the reel’s own words.',
  'Reply with the whole module, code only.',
].join('\n');

export type SceneModuleStoreOpts = {
  /** The video adapter: where targets land (adapterElementOf) and how a change is saved (commit). */
  adapter: TypeAdapter<VideoRecipe>;
  rules: VideoRules;
  /** The job's working folder, or null when it is gone. */
  dirOf(ctx: KitCtx, recipe: VideoRecipe): string | null | Promise<string | null>;
  /** The module's file id for a scene (Explainers: the scene id; Drama: its storyboard id). */
  moduleIdOf(dir: string, scene: Scene): string;
  /**
   * Whether a scene's custom_html is its whole module. Explainers: always (design writes a module). Drama: only once
   * hand-edited; before that it is a custom piece inside the compiled frame.
   */
  customIsModule(scene: Scene): boolean;
  /** The kit's own words for a folder that is gone (added after MODULE_FOLDER_GONE). */
  folderGoneNote: string;
};

/** A scene's module source from the working folder, or null when it has none there yet. */
export function readSceneModule(dir: string, moduleId: string): string | null {
  try {
    return fs.readFileSync(path.join(dir, 'assets', 'frames', `${moduleId}.js`), 'utf8');
  } catch {
    return null;
  }
}

/** Fields of a hand-edited scene that still work: they feed what is outside the picture (its voice, timing, name). */
const OPEN = /^scenes\/[^/]+\/(?:lines\/[^/]+\/(?:text|pause_ms|speed)|duration_ms|hold_ms|transition|name)$/;

/** Scene ids hand-edited in this recipe, as elements. */
export const handEditedOf = (r: VideoRecipe) => new Set(r.scenes.filter((s) => s.hand_edited && s.custom_html).map((s) => `scene:${s.id}`));

/** A failed step as htmlOf returns it. */
const miss = (r: ToolResult) => r as Extract<ToolResult, { ok: false }>;

export function sceneModuleStore(o: SceneModuleStoreOpts): HtmlStore {
  const sceneFor = (r: VideoRecipe, element: string) => sceneOf(r, element);
  return {
    elements: (post) => (post.recipe as VideoRecipe).scenes.map((s) => `scene:${s.id}`),
    elementOf: adapterElementOf(o.adapter),
    async htmlOf(ctx, element) {
      const r = recipeOf<VideoRecipe>(ctx);
      const s = sceneFor(r, element);
      if (!s) return miss(notFound(`no scene ${element}`));
      const dir = r.folder ? await o.dirOf(ctx, r) : null;
      if (!dir) return miss(failed(`${MODULE_FOLDER_GONE}. ${o.folderGoneNote}`));
      if (s.custom_html && o.customIsModule(s)) return { html: s.custom_html, placeholders: [], language: 'scene-module' };
      const code = readSceneModule(dir, o.moduleIdOf(dir, s));
      if (code == null) return miss(failed(`frame ${s.number} has no scene module in the working folder yet; render the reel once, then edit it`));
      return { html: code, placeholders: [], language: 'scene-module' };
    },
    async save(ctx, element, html) {
      const prev = recipeOf<VideoRecipe>(ctx);
      const next = clone(prev);
      const s = sceneFor(next, element);
      if (!s) return notFound(`no scene ${element}`);
      const refused = applyAt(next, `scenes/${s.id}/custom_html`, html, o.rules);
      if (refused) return failed(refused);
      s.hand_edited = true;
      const touched: Touched[] = [{ element: `scene:${s.id}`, what: 'look' }];
      return commit(o.adapter, ctx, { next, summary: `scene ${s.id} now draws from its edited code`, touched });
    },
    handEdited: (post) => handEditedOf(post.recipe as VideoRecipe),
    stillOpen(p, value) {
      const at = normPath(p);
      if (/^scenes\/[^/]+\/custom_html$/.test(at)) return value === null || value === '';
      return OPEN.test(at);
    },
    textOf: moduleText,
  };
}
