/**
 * Real or AI? fixture: one two-round set (a real image, then an AI one) on the Stories test database, a pool of four,
 * and stubs for the renderer, storage, the pool, the image layout, the reveal writer and the designer. Lifted from
 * tests/revisions-kit-real-or-ai.test.ts, which imports it; also the all-types battery's harness.
 */
import { createRealOrAiKit, roaOf } from '@/lib/revisions/kits/real-or-ai';
import type { StoriesKitDeps } from '@/lib/revisions/kits/stories/deps';
import { revealCopy } from '@/lib/stories/build/real-or-ai';
import type { FrameData, Photo } from '@/lib/stories/render/types';
import { claimNextRequested, markReady, requestSet, saveBuild, saveFrameRender } from '@/lib/stories/repository';
import { roaPoolKey, type RoaPoolPayload } from '@/lib/stories/roa/types';

import { editHtmlCases, type KitHarness } from './harness';
import { openStoriesKitDb, realUnschedule, storiesEnv, withoutSetStatus } from './stories-common';

export const real = (key: string, subject: string, difficulty: number): RoaPoolPayload => ({
  kind: 'roa',
  c: { imageKey: key, truth: 'real', subject: subject as never, trap: 'too_perfect', provenance: { kind: 'commons', url: 'https://commons.test/x', licence: 'CC BY 4.0', credit: 'Jane Roe / Wikimedia Commons', place: 'Iceland', year: '2019' }, storagePath: `roa/candidates/${key}.jpg` },
  screen: { pass: true, reasons: [], difficulty },
  reveal: '',
  payoff: 'camera',
  writtenOn: '2026-10-27',
});
export const ai = (key: string, subject: string, difficulty: number): RoaPoolPayload => ({
  kind: 'roa',
  c: { imageKey: key, truth: 'ai', subject: subject as never, trap: 'amateur', provenance: { kind: 'generated', model: 'Imagen 9', prompt: 'a phone photo of a fox at dusk', createdAt: '2026-10-01' }, storagePath: `roa/candidates/${key}.jpg` },
  screen: { pass: true, reasons: [], difficulty },
  reveal: '',
  payoff: 'prompt',
  writtenOn: '2026-10-27',
});
export const R1 = real('aaaaaaaaaaaaaaa1', 'nature_weather', 0.7);
export const A1 = ai('bbbbbbbbbbbbbbb1', 'animals', 0.8);
export const R2 = real('aaaaaaaaaaaaaaa2', 'space', 0.9);
export const A2 = ai('bbbbbbbbbbbbbbb2', 'vehicles', 0.6);
export const photoOf = (p: RoaPoolPayload): Photo => ({ src: `https://signed.test/${p.c.storagePath}`, credit: '', kind: 'scene' });

export async function seed() {
  const { db, pg, q } = await openStoriesKitDb();
  const { set } = await requestSet(db, { series: 'real_or_ai', nyDate: '2026-10-28', trigger: 'click', style: 'polished' });
  await claimNextRequested(db);
  const frames: FrameData[] = [];
  for (const [i, p] of [R1, A1].entries()) {
    const round = (i + 1) as 1 | 2;
    frames.push({ role: 'roa_question', round, photo: photoOf(p) } as FrameData);
    frames.push({ ...revealCopy(p, round, photoOf(p)), ...(i === 1 ? { cta: 'Play at link in bio' } : {}) } as FrameData);
  }
  const rows = await saveBuild(db, set.id, {
    payload: { roa: { rounds: [R1, A1].map((p) => ({ key: roaPoolKey(p.c.imageKey), truth: p.c.truth, difficulty: p.screen.difficulty, provenance: p.c.provenance })) } },
    frames: frames.map((copy, i) => ({ seq: i + 1, role: copy.role, backdrop: 'black' as const, copy, photo: (copy as { photo: Photo }).photo })),
    candidates: [],
  });
  for (const f of rows) await saveFrameRender(db, f.id, { storagePath: `sets/${set.id}/0${f.seq}-${f.role}.jpg`, jpegBytes: 1000, review: {} });
  await markReady(db, set.id, false);
  return { q, pg, setId: set.id };
}

export function stubs(over: Partial<StoriesKitDeps> = {}) {
  const calls: string[] = [];
  const uploads: string[] = [];
  const no = (name: string) => async () => {
    throw new Error(`${name} must not be called here`);
  };
  const deps: StoriesKitDeps = {
    renderStill: async () => ({ jpeg: Buffer.from('jpeg'), problems: [] }),
    composeStoryVideo: no('composeStoryVideo'),
    renderTrivia: no('renderTrivia'),
    ffmpeg: no('ffmpeg'),
    // A real (tiny) PNG: a designed or hand-edited still goes through sharp into a JPEG.
    htmlToPng: async () => (await import('sharp')).default({ create: { width: 8, height: 8, channels: 3, background: '#102030' } }).png().toBuffer(),
    // design on a still frame redraws its whole markup (common.ts storiesDesigner): the stub marks the root it was given.
    designHtml: async (i) => ({ html: (i.current ?? '<div class="st-host">x</div>').replace('class="st-host"', 'class="st-host" data-designed="1"') }),
    upload: async (p) => void uploads.push(p),
    sign: async (p) => `https://signed.test/${p}`,
    download: no('download'),
    newId: () => 'r1',
    unschedule: async () => ({ ok: true, note: '' }),
    design: async () => ({ html: '<html></html>' }),
    heldPhotos: no('heldPhotos'),
    sourceText: no('sourceText'),
    factCheck: no('factCheck'),
    rewrite: no('rewrite'),
    findPhoto: no('findPhoto'),
    photoFromUrl: no('photoFromUrl'),
    findClip: no('findClip'),
    passedOver: no('passedOver'),
    triviaCheck: no('triviaCheck'),
    triviaRewrite: no('triviaRewrite'),
    triviaDirect: no('triviaDirect'),
    triviaPool: no('triviaPool'),
    readSound: no('readSound'),
    soundLibrary: no('soundLibrary'),
    roaPool: async () => ({ pool: [R1, A1, R2, A2], used: new Set<string>() }),
    roaPhoto: async (p) => ({ photo: photoOf(p) }),
    roaLine: async (i) => (calls.push(`line:${i.brief}`), { line: 'Two hours on a ridge at minus ten' }),
    markPool: async (_q, series, keys, used) => void calls.push(`mark:${series}:${keys.join(',')}:${used}`),
    rand: () => 0.2,
    ...over,
  };
  return { deps, calls, uploads };
}


// ── The all-types battery's harness ────────────────────────────────────────────────────────────────────────────

export const harness: KitHarness = {
  vertical: 'real_or_ai',
  async setup() {
    const { q, pg, setId } = await seed();
    const { deps, calls, uploads } = stubs({ unschedule: realUnschedule });
    return storiesEnv({ vertical: 'real_or_ai', pg, q, setId, kit: createRealOrAiKit(deps), calls: { calls, uploads } });
  },
  tools: {
    browse: {
      happy: { args: { pool: 'items' } },
      badTarget: { args: { pool: 'voices' }, errors: ['not_for_this_type', 'bad_args'] },
      missingField: { args: {}, errors: ['bad_args'] },
      lockedField: { na: 'browse reads a pool; nothing is locked' },
    },
    set: {
      happy: { args: { path: 'round 1/proof', value: 'Iceland, 2019 · Jane Roe' } },
      badTarget: { args: { path: 'round 9/proof', value: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { path: 'round 1/proof' }, errors: ['bad_args'] },
      // A round's truth is locked to its image (real-or-ai.ts LOCKED): a new truth needs a new image (swap_item).
      lockedField: { args: { path: 'frames/2/copy/truth', value: 'ai' }, errors: ['bad_args'] },
    },
    arrange: {
      happy: { args: { op: 'move', target: { element: 'round 2' }, to: 1 } },
      badTarget: { args: { op: 'remove', target: { element: 'round 9' } }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { op: 'move', target: { element: 'round 2' } }, errors: ['bad_args'] },
      lockedField: { na: 'no round is locked in place; only a frame sent to Instagram is (recipe.ts writeRecipe), and a set in review has none' },
    },
    write: {
      happy: { args: { target: { element: 'round 1' }, brief: 'say how cold it was' } },
      badTarget: { args: { target: { element: 'round 9' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { element: 'round 1' } }, errors: ['bad_args'] },
      lockedField: { args: { target: { path: 'frames/2/copy/truth' }, brief: 'say it was AI' }, errors: ['bad_args'] },
    },
    design: {
      happy: { args: { target: { path: 'frames/4' }, brief: 'a thin orange rule above the call to action' } },
      badTarget: { args: { target: { path: 'frames/9' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { path: 'frames/4' } }, errors: ['bad_args'] },
      lockedField: { na: 'a design layer is only locked on a frame sent to Instagram (common.ts `sent`); a set in review has none' },
    },
    swap_item: {
      happy: { args: { target: { element: 'round 2' } } },
      badTarget: { args: { target: { element: 'round 9' } }, errors: ['not_found', 'bad_args'] },
      missingField: { na: 'swap_item needs no topic or pick: with neither it draws a pool image of the round\'s truth (real-or-ai.ts remake)' },
      lockedField: { na: 'the truth a swap keeps is enforced by the swap itself (it only draws the same truth); nothing else is locked in review' },
    },
    edit_html: editHtmlCases(),
  },
  freeSet: { path: 'round 1/proof', values: ['Iceland, 2019 · Jane Roe', 'Shot in Iceland in 2019 by Jane Roe'] },
  notes: {
    wording: { instruction: 'Round 1: say where and when it was shot', stageTag: 'reveal', calls: [{ tool: 'set', input: { path: 'round 1/proof', value: 'Iceland, 2019 · Jane Roe' } }] },
    visual: { instruction: 'Add a thin orange rule above the call to action', stageTag: 'render', calls: [{ tool: 'design', input: { target: { path: 'frames/4' }, brief: 'a thin orange rule above the call to action' } }] },
    remake: {
      instruction: 'Use a different AI image in round 2',
      stageTag: 'pick',
      calls: [{ tool: 'swap_item', input: { target: { element: 'round 2' } } }],
      expect(_env, _row, now) {
        const rounds = roaOf(now.recipe as never).rounds;
        if (rounds[1]?.key !== roaPoolKey(A2.c.imageKey) || rounds[1]?.truth !== 'ai') throw new Error(`round 2 is ${JSON.stringify(rounds[1])}`);
      },
    },
  },
  paid: { tool: 'write', input: { target: { element: 'round 1' }, brief: 'say how cold it was' } },
  signBucket: 'stories', // lib/revisions/kits/stories/live.ts upload/sign → lib/stories/storage.ts STORIES_BUCKET
  sampleKey: 'sets/72000000-0000-4000-8000-000000000003/02-roa_reveal.jpg',
  worker: 'social',
  // The set's live status rides in the recipe (stories/recipe.ts SetRec.status); "back as it was" means its content.
  comparable: withoutSetStatus,
};
