/**
 * Revisions that do anything: the Morning Download kit (`stories`) on PGlite (openLocalStoriesDb). Offline: the
 * renderer, storage, the writer, the fact check, the photo and clip finders and the designer are stubs. One small set.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createCostMeter } from '@/lib/revisions/caps';
import { LEAF_TOOLS, TYPE_LEAVES } from '@/lib/revisions/coverage';
import type { KitCtx, RevisionKit, ToolResult } from '@/lib/revisions/kit';
import { createStoriesKit, deriveDownstream } from '@/lib/revisions/kits/stories';
import type { StoriesKitDeps } from '@/lib/revisions/kits/stories/deps';
import { readRecipe } from '@/lib/revisions/kits/stories/recipe';
import { STALE_NOTE } from '@/lib/revisions/toolbox';
import type { Query } from '@/lib/social/store/pg';
import { openLocalStoriesDb } from '@/lib/stories/local-db';
import type { FrameData, Photo } from '@/lib/stories/render/types';
import { approveSet, claimNextRequested, markReady, requestSet, saveBuild, saveFrameRender } from '@/lib/stories/repository';

const A: Photo = { src: 'https://img.test/a.jpg', credit: 'Photo: A', kind: 'scene' };
const B: Photo = { src: 'https://img.test/b.jpg', credit: 'Photo: B', kind: 'scene' };
const C: Photo = { src: 'https://img.test/c.jpg', credit: 'Photo: C', kind: 'scene' };
const MD: FrameData[] = [
  { role: 'opener', date: 'Wednesday, October 28', storyCount: 2, photo: A },
  { role: 'story', headline: 'OpenAI opened a London office that will hire 200 people.', source: { verb: 'via', name: 'Wired' }, photo: A },
  { role: 'story', headline: 'Nvidia posted record revenue as data center sales doubled.', source: { verb: 'via', name: 'Reuters' }, photo: B },
  { role: 'closer' },
];
const STORIES = [
  { key: 'wired.com/openai', headline: (MD[1] as { headline: string }).headline, url: 'https://wired.com/openai', source: 'Wired' },
  { key: 'reuters.com/nvidia', headline: (MD[2] as { headline: string }).headline, url: 'https://reuters.com/nvidia', source: 'Reuters' },
];

async function seed(o: { approve?: boolean } = {}) {
  const { db } = await openLocalStoriesDb();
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
  const q: Query = async (text, params) => ({ rows: (await db.query(text, params)).rows as never[] });
  return { q, setId: set.id };
}

function stubs(over: Partial<StoriesKitDeps> = {}) {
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
    htmlToPng: async () => Buffer.from('png'),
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

async function ctxOf(kit: RevisionKit, q: Query, setId: string): Promise<KitCtx> {
  const post = await kit.load(q, { setId });
  assert.ok(post);
  return { q, refs: { setId }, post, meter: createCostMeter(2), attachments: [], now: () => new Date('2026-10-28T12:00:00Z') };
}
const ok = (r: ToolResult) => {
  assert.equal(r.ok, true, r.ok ? '' : `${r.error}: ${r.note}`);
  return r as Extract<ToolResult, { ok: true }>;
};

test('coverage: every stories leaf is makeable by a tool the kit has', () => {
  const kit = createStoriesKit(stubs().deps);
  for (const leaf of TYPE_LEAVES.stories) assert.ok(LEAF_TOOLS[leaf]!.some((t) => kit.tools[t]), `leaf ${leaf}`);
  assert.equal(kit.vertical, 'stories');
});

test('set changes only the addressed field; snapshot then restore gives the set back', async () => {
  const { q, setId } = await seed();
  const kit = createStoriesKit(stubs().deps);
  const before = await readRecipe(q, setId);
  const snap = await kit.snapshot(q, { setId });
  const r = ok(await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'frames/2/headline', value: 'OpenAI will hire 200 people in London.' }));
  assert.equal(r.factsChanged, true);
  const after = (await readRecipe(q, setId))!;
  assert.equal((after.frames[1]!.copy as { headline: string }).headline, 'OpenAI will hire 200 people in London.');
  for (const i of [0, 2, 3]) assert.deepEqual(after.frames[i]!.copy, before!.frames[i]!.copy);
  await kit.restore(q, { setId }, snap);
  assert.deepEqual(await readRecipe(q, setId), before);
});

test('raw frames/<n>/copy fallback works; the role is refused; nothing is written off review', async () => {
  const { q, setId } = await seed();
  const kit = createStoriesKit(stubs().deps);
  ok(await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'frames/4/copy/note', value: 'see you tomorrow' }));
  assert.equal(((await readRecipe(q, setId))!.frames[3]!.copy as { note?: string }).note, 'see you tomorrow');
  const role = await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'frames/4/copy/role', value: 'story' });
  assert.equal(role.ok, false);
  const locked = await seed({ approve: true });
  const res = await kit.tools.set!.run(await ctxOf(kit, locked.q, locked.setId), { path: 'frames/2/headline', value: 'x y z.' });
  assert.equal(res.ok, false);
});

test('find takes a url (G1) and finds a band clip; caption is not for this type', async () => {
  const { q, setId } = await seed();
  const s = stubs();
  const kit = createStoriesKit(s.deps);
  ok(await kit.tools.find!.run(await ctxOf(kit, q, setId), { target: { path: 'frames/3/photo' }, url: 'https://img.test/given.jpg' } as never));
  assert.equal(((await readRecipe(q, setId))!.frames[2]!.copy as { photo: Photo }).photo.src, 'https://img.test/given.jpg');
  assert.ok(s.calls.includes('photoFromUrl:https://img.test/given.jpg'));
  ok(await kit.tools.find!.run(await ctxOf(kit, q, setId), { target: { path: 'frames/2/video' }, query: 'clip' } as never));
  assert.ok(s.calls.some((c) => c.startsWith("findClip:")), s.calls.join(" | "));
  assert.ok(((await readRecipe(q, setId))!.frames[1]!.copy as { video?: unknown }).video);
  const caption = await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'caption', value: 'x' });
  assert.equal(caption.ok, false);
});

test('swap_item replaces one story frame from the passed-over stories; the other frames stay', async () => {
  const { q, setId } = await seed();
  const s = stubs({ rewrite: async () => ({ headline: 'Meta shipped a new open model on Tuesday.' }) });
  const kit = createStoriesKit(s.deps);
  const before = (await readRecipe(q, setId))!;
  ok(await kit.tools.swap_item!.run(await ctxOf(kit, q, setId), { target: { element: before.frames[2]!.id } }));
  const after = (await readRecipe(q, setId))!;
  assert.equal((after.frames[2]!.copy as { headline: string }).headline, 'Meta shipped a new open model on Tuesday.');
  assert.deepEqual(after.frames[1]!.copy, before.frames[1]!.copy);
  assert.equal((after.set.payload.stories as Array<{ key: string }>)[1]!.key, 'verge.com/meta');
  assert.ok(Array.isArray(after.set.payload.revision_swaps));
});

test('render redraws only touched frames plus the opener, under new file keys, and runs downstream steps', async () => {
  const { q, setId } = await seed();
  const s = stubs();
  const kit = createStoriesKit(s.deps);
  const before = (await readRecipe(q, setId))!;
  const ctx = await ctxOf(kit, q, setId);
  ok(await kit.tools.set!.run(ctx, { path: 'frames/3/layout', value: 'type' }));
  const out = await kit.render(ctx, [{ element: before.frames[2]!.id, what: 'look' }]);
  const after = (await readRecipe(q, setId))!;
  assert.match(after.frames[2]!.storage_path!, /\.revr1\.jpg$/);
  assert.match(after.frames[0]!.storage_path!, /\.revr1\.jpg$/, 'the opener peek follows the story');
  assert.equal(after.frames[1]!.storage_path, before.frames[1]!.storage_path, 'an untouched story keeps its file');
  assert.equal(after.frames[3]!.storage_path, before.frames[3]!.storage_path);
  assert.ok(!s.uploads.includes(before.frames[2]!.storage_path!), 'never overwrites the old file');
  assert.ok(out.files.includes(after.frames[2]!.storage_path!));
  const peek = (after.frames[0]!.copy as { peek?: Array<Photo | null> }).peek;
  assert.equal(peek?.[1] ?? null, null, 'the peek has no photo for a type-only story');
});

test('deriveDownstream: the opener counts the story frames', async () => {
  const { q, setId } = await seed();
  const r = (await readRecipe(q, setId))!;
  r.frames = r.frames.filter((f) => f.seq !== 3);
  const { next } = deriveDownstream(r);
  assert.equal((next.frames[0]!.copy as { storyCount: number }).storyCount, 1);
});

test('checks: source name must match the story (hard); length and count are soft', async () => {
  const { q, setId } = await seed();
  const kit = createStoriesKit(stubs().deps);
  ok(await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'frames/2/source/name', value: 'Bloomberg' }));
  const fc = await kit.factCheck(await ctxOf(kit, q, setId), []);
  assert.ok(fc.hard.some((h) => /Bloomberg|source/i.test(h)), fc.hard.join('; '));
  ok(await kit.tools.set!.run(await ctxOf(kit, q, setId), { path: 'frames/3/headline', value: `${'A very long line. '.repeat(20)}` }));
  const tc = await kit.typeChecks(await ctxOf(kit, q, setId));
  assert.ok(tc.soft.length > 0);
});

test('design stores a custom layer; render lays it over the frame (D5, D6)', async () => {
  const { q, setId } = await seed();
  let overlaid = 0;
  const s = stubs({ renderStill: async (_f, o) => (o && overlaid++, { jpeg: Buffer.from('jpeg'), problems: [] }) });
  const kit = createStoriesKit(s.deps);
  const ctx = await ctxOf(kit, q, setId);
  const r = ok(await kit.tools.design!.run(ctx, { target: { path: 'frames/4' }, brief: 'a thin orange rule above the sign-off' }));
  assert.ok(r.setAside?.length);
  await kit.render(ctx, r.touched);
  assert.equal(overlaid, 1);
});

test('stale write: a set changed after the agent read it is not overwritten (item 8)', async () => {
  const { q, setId } = await seed();
  const kit = createStoriesKit(stubs().deps);
  const mine = await ctxOf(kit, q, setId);
  const theirs = await ctxOf(kit, q, setId);
  ok(await kit.tools.set!.run(theirs, { path: 'frames/3/headline', value: 'Changed by someone else.' }));
  const before = await readRecipe(q, setId);
  const r = await kit.tools.set!.run(mine, { path: 'frames/2/headline', value: 'From an old read.' });
  assert.ok(!r.ok && r.error === 'failed' && r.note === STALE_NOTE, JSON.stringify(r));
  assert.deepEqual(await readRecipe(q, setId), before, 'nothing was saved');
});
