/**
 * Morning Download (`stories`) fixture: one small set (opener, two story frames, closer) on the Stories test database,
 * and stubs for every live dependency of the kit (renderer, storage, writer, fact check, photo and clip finders,
 * designer). Lifted from tests/revisions-kit-stories.test.ts, which imports it; also the all-types battery's harness.
 */
import { createStoriesKit } from '@/lib/revisions/kits/stories';
import type { StoriesKitDeps } from '@/lib/revisions/kits/stories/deps';
import type { Query } from '@/lib/social/store/pg';
import type { FrameData, Photo } from '@/lib/stories/render/types';
import { approveSet, claimNextRequested, markReady, requestSet, saveBuild, saveFrameRender } from '@/lib/stories/repository';

import { editHtmlCases, type KitHarness } from './harness';
import { openStoriesKitDb, realUnschedule, storiesEnv, withoutSetStatus } from './stories-common';

export const A: Photo = { src: 'https://img.test/a.jpg', credit: 'Photo: A', kind: 'scene' };
export const B: Photo = { src: 'https://img.test/b.jpg', credit: 'Photo: B', kind: 'scene' };
export const C: Photo = { src: 'https://img.test/c.jpg', credit: 'Photo: C', kind: 'scene' };
export const MD: FrameData[] = [
  { role: 'opener', date: 'Wednesday, October 28', storyCount: 2, photo: A },
  { role: 'story', headline: 'OpenAI opened a London office that will hire 200 people.', source: { verb: 'via', name: 'Wired' }, photo: A },
  { role: 'story', headline: 'Nvidia posted record revenue as data center sales doubled.', source: { verb: 'via', name: 'Reuters' }, photo: B },
  { role: 'closer' },
];
export const STORIES = [
  { key: 'wired.com/openai', headline: (MD[1] as { headline: string }).headline, url: 'https://wired.com/openai', source: 'Wired' },
  { key: 'reuters.com/nvidia', headline: (MD[2] as { headline: string }).headline, url: 'https://reuters.com/nvidia', source: 'Reuters' },
];

export async function seed(o: { approve?: boolean } = {}) {
  const { db, pg, q } = await openStoriesKitDb();
  const { set } = await requestSet(db, { series: 'morning_download', nyDate: '2026-10-28', trigger: 'click', style: 'polished' });
  await claimNextRequested(db);
  const rows = await saveBuild(db, set.id, {
    payload: { stories: STORIES, photo_log: [{ frame: 'story 1', picked: A.src, steps: ['picked'] }, { frame: 'story 2', picked: B.src, steps: ['picked'] }] },
    frames: MD.map((copy, i) => ({ seq: i + 1, role: copy.role, backdrop: 'black' as const, copy, photo: 'photo' in copy ? (copy.photo ?? null) : null })),
    candidates: [],
  });
  for (const f of rows) await saveFrameRender(db, f.id, { storagePath: `sets/${set.id}/0${f.seq}-${f.role}.jpg`, jpegBytes: 1000, review: {} });
  await markReady(db, set.id, false);
  if (o.approve) await approveSet(db, set.id);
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
    ffmpeg: async () => Buffer.from('mp4'),
    // A real (tiny) PNG: a designed or hand-edited still goes through sharp into a JPEG.
    htmlToPng: async () => (await import('sharp')).default({ create: { width: 8, height: 8, channels: 3, background: '#102030' } }).png().toBuffer(),
    // design on a still frame redraws its whole markup (common.ts storiesDesigner): the stub marks the root it was given.
    designHtml: async (i) => (calls.push(`designHtml:${i.brief.split('\n')[0]}`), { html: (i.current ?? '<div class="st-host">x</div>').replace('class="st-host"', 'class="st-host" data-designed="1"') }),
    upload: async (p) => void uploads.push(p),
    sign: async (p) => `https://signed.test/${p}`,
    download: async () => Buffer.from(''),
    newId: () => 'r1',
    unschedule: async () => ({ ok: true, note: 'unscheduled' }),
    design: async (i) => (calls.push(`design:${i.brief}`), { html: '<html><body style="background:transparent">x</body></html>' }),
    heldPhotos: async () => new Set(['https://img.test/held.jpg']),
    sourceText: async () => ({ text: 'The article. OpenAI will hire 200 people in London.', headline: 'OpenAI London' }),
    factCheck: async (i) => (calls.push(`fact:${i.words}`), { ok: true, why: '' }),
    rewrite: async (i) => (calls.push(`rewrite:${i.instruction}`), { headline: 'OpenAI will hire 200 people at a new London office.' }),
    photoRoute: async (i) => (calls.push(`route:${i.query ?? ''}|${[...(i.exclude ?? [])].sort().join(',')}`), { url: 'https://found.test/route.jpg', credit: 'A. Person / Wikimedia Commons', source: 'commons' as const }),
    makeImage: async (i, m) => (m.spend(0.07), calls.push(`made:${i.brief}`), { url: 'https://signed.test/made.png', credit: 'AI-generated image', model: 'stub' }),
    findPhoto: async (i) => (calls.push(`findPhoto:${[...i.exclude].sort().join(',')}`), { photo: C, log: ['found'] }),
    photoFromUrl: async (i) => (calls.push(`photoFromUrl:${i.url}`), { photo: { ...C, src: i.url } }),
    findClip: async (i) => (calls.push(`findClip:${i.story.key}`), { video: { src: 'sets/x/clip.mp4', fit: 'crop', seconds: 6, credit: 'Video: X', sourceUrl: 'https://x.test/v' } as never, poster: C }),
    passedOver: async () => [{ key: 'verge.com/meta', headline: 'Meta shipped a new model.', url: 'https://verge.com/meta', source: 'The Verge' }],
    triviaCheck: no('triviaCheck'),
    triviaRewrite: no('triviaRewrite'),
    triviaDirect: no('triviaDirect'),
    triviaPool: no('triviaPool'),
    readSound: no('readSound'),
    soundLibrary: no('soundLibrary'),
    roaPool: no('roaPool'),
    roaPhoto: no('roaPhoto'),
    roaLine: no('roaLine'),
    markPool: no('markPool'),
    rand: () => 0.3,
    ...over,
  };
  return { deps, calls, uploads };
}

// ── The all-types battery's harness ────────────────────────────────────────────────────────────────────────────

/** Frame 3 carries a band clip in the harness, so `time` and `score mix` (clip-only tools) have something to work on. */
const CLIP = { path: 'sets/x/clip.mp4', seconds: 6, tier: 'good', sourceUrl: 'https://x.test/v', fit: 'crop' };

async function withClip(q: Query, setId: string) {
  await q(`UPDATE stories.frames SET copy = copy || jsonb_build_object('video', $2::jsonb) WHERE set_id = $1::uuid AND seq = 3`, [setId, JSON.stringify(CLIP)]);
}

export const harness: KitHarness = {
  vertical: 'stories',
  async setup() {
    const { q, pg, setId } = await seed();
    await withClip(q, setId);
    const { deps, calls, uploads } = stubs({ unschedule: realUnschedule, composeStoryVideo: async () => Buffer.from('mp4') });
    return storiesEnv({ vertical: 'stories', pg, q, setId, kit: createStoriesKit(deps), calls: { calls, uploads } });
  },
  tools: {
    browse: {
      happy: { args: { pool: 'items' } },
      badTarget: { args: { pool: 'voices' }, errors: ['not_for_this_type', 'bad_args'] },
      missingField: { args: {}, errors: ['bad_args'] },
      lockedField: { na: 'browse reads a pool; nothing is locked' },
    },
    set: {
      happy: { args: { path: 'frames/2/headline', value: 'OpenAI will hire 200 people in London.' } },
      badTarget: { args: { path: 'frames/9/headline', value: 'x y z.' }, errors: ['not_found'] },
      missingField: { args: { path: 'frames/2/headline' }, errors: ['bad_args'] },
      lockedField: { args: { path: 'frames/4/copy/role', value: 'story' }, errors: ['bad_args'] },
    },
    arrange: {
      happy: { args: { op: 'move', target: { path: 'frames/3' }, to: 2 } },
      badTarget: { args: { op: 'remove', target: { path: 'frames/9' } }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { path: 'frames/2' } }, errors: ['bad_args'] },
      lockedField: { na: 'no frame is locked in place; only a frame sent to Instagram is (recipe.ts writeRecipe), and a set in review has none' },
    },
    time: {
      happy: { args: { op: 'place', what: 'frames/3', at_ms: 0, end_ms: 4000 } },
      badTarget: { args: { op: 'place', what: 'frames/9', at_ms: 0, end_ms: 4000 }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { op: 'place', what: 'frames/3', at_ms: 0 }, errors: ['bad_args'] },
      lockedField: { na: 'a clip is only locked on a frame sent to Instagram; a set in review has none' },
    },
    write: {
      happy: { args: { target: { path: 'frames/2/headline' }, brief: 'say how many people' } },
      badTarget: { args: { target: { path: 'frames/9/headline' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { path: 'frames/2/headline' } }, errors: ['bad_args'] },
      lockedField: { na: 'a story line is only locked on a frame sent to Instagram; a set in review has none' },
    },
    find: {
      happy: { args: { target: { path: 'frames/2/photo' }, query: 'a London office' } },
      badTarget: { args: { target: { path: 'frames/9/photo' }, query: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { query: 'a London office' }, errors: ['bad_args', 'not_found'] },
      lockedField: { na: 'a photo is only locked on a frame sent to Instagram (stories.ts mediaField `sent`); a set in review has none' },
    },
    score: {
      happy: { args: { op: 'mix', target: { path: 'frames/3' }, level_db: -6 } },
      badTarget: { args: { op: 'mix', target: { path: 'frames/9' }, level_db: -6 }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { op: 'mix', target: { path: 'frames/3' } }, errors: ['bad_args'] },
      lockedField: { na: 'a clip is only locked on a frame sent to Instagram; a set in review has none' },
    },
    design: {
      happy: { args: { target: { path: 'frames/4' }, brief: 'a thin orange rule above the sign-off' } },
      badTarget: { args: { target: { path: 'frames/9' }, brief: 'x' }, errors: ['not_found', 'bad_args'] },
      missingField: { args: { target: { path: 'frames/4' } }, errors: ['bad_args'] },
      lockedField: { na: 'a design layer is only locked on a frame sent to Instagram (common.ts `sent`); a set in review has none' },
    },
    swap_item: {
      happy: { args: { target: { path: 'frames/3' } } },
      badTarget: { args: { target: { path: 'frames/9' } }, errors: ['not_found', 'bad_args'] },
      missingField: { na: 'swap_item needs no topic or link: with neither it takes the best passed-over story (toolbox/tools/swap_item.ts)' },
      lockedField: { na: 'a frame is only locked once sent to Instagram; a set in review has none' },
    },
    generate: {
      happy: { args: { target: { path: 'frames/3/photo' }, kind: 'image', brief: 'a glowing scene' } },
      badTarget: { args: { target: { path: 'frames/9/photo' }, kind: 'image', brief: 'x' }, errors: ['not_found', 'bad_args', 'failed'] },
      missingField: { args: { target: { path: 'frames/3/photo' }, kind: 'image' }, errors: ['bad_args'] },
      lockedField: { na: 'a made image sets the no-AI rule aside; nothing locks the photo' },
    },
    edit_html: editHtmlCases(),
  },
  freeSet: { path: 'frames/2/headline', values: ['OpenAI will hire 200 people in London.', 'OpenAI is hiring 200 people for a London office.'] },
  notes: {
    wording: { instruction: 'Frame 2: say it is hiring 200 people in London', stageTag: 'write', calls: [{ tool: 'set', input: { path: 'frames/2/headline', value: 'OpenAI is hiring 200 people for its new London office.' } }] },
    visual: {
      instruction: 'Swap the frame 2 photo for the London office',
      stageTag: 'photo',
      calls: [{ tool: 'find', input: { target: { path: 'frames/2/photo' }, query: 'a London office' } }],
      expect(_env, _row, now) {
        const f = (now.recipe as { frames: Array<{ copy: { photo?: Photo } }> }).frames[1]!;
        if (f.copy.photo?.src !== 'https://found.test/route.jpg') throw new Error(`frame 2 photo is ${f.copy.photo?.src}`);
      },
    },
    remake: {
      instruction: 'Swap the Nvidia story for another one',
      stageTag: 'pick',
      calls: [{ tool: 'swap_item', input: { target: { path: 'frames/3' } } }],
      expect(_env, _row, now) {
        const stories = (now.recipe as { set: { payload: { stories: Array<{ key: string }> } } }).set.payload.stories;
        if (stories[1]?.key !== 'verge.com/meta') throw new Error(`story 2 is ${stories[1]?.key}`);
      },
    },
  },
  paid: { tool: 'write', input: { target: { path: 'frames/2/headline' }, brief: 'say how many people' } },
  signBucket: 'stories', // lib/revisions/kits/stories/live.ts upload/sign → lib/stories/storage.ts STORIES_BUCKET
  sampleKey: 'sets/72000000-0000-4000-8000-000000000003/02-story.jpg',
  worker: 'social',
  // The set's live status rides in the recipe (stories/recipe.ts SetRec.status); "back as it was" means its content.
  comparable: withoutSetStatus,
};
