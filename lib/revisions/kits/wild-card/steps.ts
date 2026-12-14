/**
 * The Wild Card kit's paid steps: Lucas's makers in fix mode, as lib/wild-card/hub/seed.ts revisePost runs them (the
 * same Engine object its resolve() gives it), but without its database writes: the kit saves the result through the
 * shared toolbox, so Undo and the stale check work like every other type. Worker only: it pulls the generator.
 *
 * Each maker call gets a fresh SpendTally; what the tally shows after it is charged to the message's meter at once.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type Anthropic from '@anthropic-ai/sdk';

import type { FrameRef } from '@/lib/wild-card/db/types';
import { archivePhoto, generatedPicture, PictureSpend } from '@/lib/wild-card/generator/images';
import type { AssetRow } from '@/lib/wild-card/generator/types';
import { orderLine, postFlags } from '@/lib/wild-card/generator/make-post';
import { renderFrames as renderFramesLive } from '@/lib/wild-card/generator/render';
import type { CallStats } from '@/lib/wild-card/ideator/types';
import type { Post, RenderedFrame } from '@/lib/wild-card/generator/post-types';
import type { Engine } from '@/lib/wild-card/hub/deps';
import { storePostFrames } from '@/lib/wild-card/hub/frames';
import { changedFrames } from '@/lib/wild-card/hub/seed';
import { createSpendTally, type MessagesCreate, type SpendTally } from '@/lib/wild-card/trend/llm';

import type { Metered } from '../../toolbox';
import { swapPicture, type StepIn, type WildCardSteps } from '../wild-card';

export type StepEngine = Pick<Engine, 'writeWords' | 'composePost' | 'writeCaption' | 'reviewPost' | 'upload' | 'download'> & Partial<Pick<Engine, 'pictures'>>;

export type WildCardStepOptions = {
  engine: StepEngine;
  create: MessagesCreate;
  /** Revision working folders and downloaded frames go under dataDir/revisions/<postId>/. */
  dataDir: string;
  rootDir: string;
  /** Each maker call's own cap (the meter holds the message's line). */
  capUsd: number;
  /** The inspiring post's slides, when its card is still on this machine (revisePost reads them the same way). */
  inspiring?: (post: Post) => Promise<Anthropic.ImageBlockParam[]>;
  /** renderFrames (tests stub it: it opens Chromium). */
  renderFrames?: typeof renderFramesLive;
  /** storePostFrames (tests stub it: it converts real PNGs). */
  storeFrames?: typeof storePostFrames;
  now?: () => Date;
  log?: (line: string) => void;
  /** The bytes of a picture the person gave (a link or an upload's url); tests stub it. */
  fetchImage?: (source: string) => Promise<Buffer>;
};

/** A link's or a local file's bytes; a link must answer with an image. */
async function fetchImageLive(source: string): Promise<Buffer> {
  if (!/^https?:\/\//i.test(source)) return readFile(source.replace(/^file:/, ''));
  const res = await fetch(source);
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok) throw new Error(`the picture at ${source} could not be fetched (HTTP ${res.status})`);
  if (type && !type.startsWith('image/')) throw new Error(`${source} is not a picture (${type})`);
  return Buffer.from(await res.arrayBuffer());
}

const exists = (file: string) => stat(file).then(() => true, () => false);

/**
 * The composer draws every frame again on a fix, so it never sees a hand edit: the hand-edited frames come back as
 * they were (HTML, mark, render and issues), and so count as unchanged (their stored files stay).
 */
export function keepHandEdited(before: Post['composed'], after: Post['composed']): Post['composed'] {
  const mine = new Map(before.frames.filter((f) => f.handEdited).map((f) => [f.n, f]));
  if (!mine.size) return after;
  const rendered = new Map(before.rendered.map((r) => [r.n, r]));
  return {
    ...after,
    frames: after.frames.map((f) => mine.get(f.n) ?? f),
    rendered: after.rendered.map((r) => (mine.has(r.n) && rendered.has(r.n) ? rendered.get(r.n)! : r)),
    issues: [...after.issues.filter((x) => !mine.has(x.frame)), ...before.issues.filter((x) => mine.has(x.frame))],
  };
}

export function createWildCardSteps(o: WildCardStepOptions): WildCardSteps {
  const { engine, create, capUsd } = o;
  const store = o.storeFrames ?? storePostFrames;
  const render = o.renderFrames ?? renderFramesLive;
  const now = o.now ?? (() => new Date());
  const log = o.log ?? ((line: string) => console.log(`[wild-card revise] ${line}`));
  const stampOf = () => now().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const dirOf = (postId: string, stamp: string) => path.join(o.dataDir, 'revisions', postId, stamp);

  /** One maker call on a fresh tally; what it spent is charged to the meter (also when it throws). */
  async function call<T>(m: Metered, stats: CallStats[], fn: (tally: SpendTally) => Promise<T & { stats?: CallStats }>): Promise<T> {
    m.check();
    const tally = createSpendTally();
    try {
      const out = await fn(tally);
      if (out.stats) stats.push(out.stats);
      return out;
    } finally {
      if (tally.costUsd > 0) m.spend(tally.costUsd);
    }
  }

  async function inspiring(post: Post): Promise<Anthropic.ImageBlockParam[]> {
    if (!o.inspiring) return [];
    try {
      return await o.inspiring(post);
    } catch (e) {
      log(`the inspiring post's slides could not be read: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
  }

  /** The frames as they stand: the made PNGs where the post was made on this machine, else the stored JPEGs. */
  async function framesNow(i: StepIn, dir: string): Promise<RenderedFrame[]> {
    const made = i.post.composed.rendered;
    if (made.length === i.frames.length && (await Promise.all(made.map((f) => exists(f.png)))).every(Boolean)) return made;
    const into = path.join(dir, 'before');
    await mkdir(into, { recursive: true });
    const out: RenderedFrame[] = [];
    for (const [k, f] of i.frames.entries()) {
      const file = path.join(into, `frame-${k + 1}.jpg`);
      await writeFile(file, await engine.download(f.path));
      out.push({ n: k + 1, png: file });
    }
    return out;
  }

  /** The composer needs the post's ready assets on this disk (revisePost refuses the same way). */
  async function needAssets(p: Post): Promise<void> {
    const files = p.assets.filter((a) => a.status === 'ready' && a.file).map((a) => a.file!);
    const gone = (await Promise.all(files.map(async (f) => ((await exists(f)) ? null : f)))).filter(Boolean);
    if (gone.length) throw new Error(`this post's working files are not on this machine (${gone.length} assets, e.g. ${gone[0]}); only its caption and words can change`);
  }

  /** Only frames whose HTML changed go to the bucket, under a fresh name; the others keep their files. */
  async function storeChanged(i: StepIn, before: Post['composed'], after: Post['composed'], stamp: string): Promise<{ frames: FrameRef[]; changed: number[] }> {
    const changed = changedFrames(before, after);
    const byN = new Map(after.rendered.map((f) => [f.n, f.png]));
    const stored = await store(i.postId, changed.map((n) => byN.get(n)!), { upload: engine.upload, numbers: changed, tag: `r${stamp}` });
    const next = [...i.frames];
    changed.forEach((n, k) => (next[n - 1] = stored[k]!));
    log(`revise ${i.postId}: frames ${changed.join(', ') || 'none'} changed`);
    return { frames: next.slice(0, after.rendered.length), changed };
  }

  /** Frames drawn straight from their stored HTML by the renderer, no composer. */
  async function drawHand(i: StepIn & { draw: number[] }) {
    const p = i.post;
    const stamp = stampOf();
    await needAssets(p);
    const frames = p.composed.frames.filter((f) => i.draw.includes(f.n));
    const { rendered, issues } = await render({ frames, charter: p.charter, words: p.words, outDir: dirOf(i.postId, stamp), root: o.rootDir });
    // renderFrames reports every charter frame it was not given; only the drawn frames' issues are this step's.
    const mine = issues.filter((x) => i.draw.includes(x.frame));
    const png = new Map(rendered.map((r) => [r.n, r.png]));
    for (const n of i.draw) {
      if (!png.has(n)) throw new Error(`frame ${n} could not be drawn (${mine.find((x) => x.frame === n && x.kind === 'render-error')?.message ?? 'no picture came back'})`);
    }
    const stored = await store(i.postId, i.draw.map((n) => png.get(n)!), { upload: engine.upload, numbers: i.draw, tag: `r${stamp}` });
    const next = [...i.frames];
    i.draw.forEach((n, k) => (next[n - 1] = stored[k]!));
    log(`edit_html ${i.postId}: frames ${i.draw.join(', ')} drawn without the composer`);
    const done = new Set(i.draw);
    const composed: Post['composed'] = {
      ...p.composed,
      rendered: [...p.composed.rendered.filter((r) => !done.has(r.n)), ...i.draw.map((n) => ({ n, png: png.get(n)! }))].sort((a, b) => a.n - b.n),
      issues: [...p.composed.issues.filter((x) => !done.has(x.frame)), ...mine],
    };
    return { post: { ...p, composed, flags: postFlags(p.review, composed.issues, p.assets) }, frames: next, changed: [...i.draw] };
  }

  const spentOn = (p: Post, m: Metered, before: number, stats: CallStats[]): Pick<Post, 'costUsd' | 'stats'> => ({ costUsd: p.costUsd + (m.spent - before), stats: [...p.stats, ...stats] });

  return {
    async remake(i, m) {
      const p = i.post;
      const start = m.spent;
      const stamp = stampOf();
      const dir = dirOf(i.postId, stamp);
      await needAssets(p);
      const images = await inspiring(p);
      const note = `Note from the review: ${i.note}`;
      const order = orderLine({ to: 'writer', frame: i.scope.kind === 'frame' ? i.scope.n : null, element: null, fix: note });
      const stats: CallStats[] = [];
      const w = await call(m, stats, (tally) => engine.writeWords({ create, charter: p.charter, images, fix: { words: p.words, orders: [order] }, tally, capUsd }));
      const wordsChanged = JSON.stringify(w.words.slots) !== JSON.stringify(p.words.slots);
      const composed = keepHandEdited(
        p.composed,
        await call(m, stats, (tally) => engine.composePost({ create, charter: p.charter, words: w.words, assets: p.assets, images, outDir: dir, fixOrders: [order], tally, capUsd, root: o.rootDir })),
      );
      let caption = p.caption;
      // A caption set earlier in this message is kept: the remake never writes over the person's own caption.
      const rewrite = !i.keepCaption && (wordsChanged || i.scope.kind === 'post');
      if (rewrite) {
        const c = await call(m, stats, (tally) =>
          engine.writeCaption({ create, charter: p.charter, words: w.words, frames: composed.rendered, fix: i.scope.kind === 'post' ? { caption, orders: [note] } : undefined, tally, capUsd, rootDir: o.rootDir }),
        );
        caption = c.caption;
      }
      const stored = await storeChanged(i, p.composed, composed, stamp);
      const post: Post = { ...p, words: w.words, composed, caption, flags: postFlags(p.review, composed.issues, p.assets), ...spentOn(p, m, start, stats) };
      return { post, caption, frames: stored.frames, changed: stored.changed, captionRewritten: rewrite && caption !== p.caption };
    },

    async caption(i, m) {
      const p = i.post;
      const start = m.spent;
      const stamp = stampOf();
      const frames = await framesNow(i, dirOf(i.postId, stamp));
      const stats: CallStats[] = [];
      const c = await call(m, stats, (tally) =>
        engine.writeCaption({ create, charter: p.charter, words: p.words, frames, fix: { caption: i.caption, orders: [`Note from the review: ${i.note}`] }, tally, capUsd, rootDir: o.rootDir }),
      );
      return { caption: c.caption, post: { ...p, caption: c.caption, ...spentOn(p, m, start, stats) } };
    },

    async redraw(i, m) {
      const p = i.post;
      const start = m.spent;
      const stamp = stampOf();
      await needAssets(p);
      const images = await inspiring(p);
      const stats: CallStats[] = [];
      const composed = keepHandEdited(
        p.composed,
        await call(m, stats, (tally) => engine.composePost({ create, charter: p.charter, words: p.words, assets: p.assets, images, outDir: dirOf(i.postId, stamp), fixOrders: i.orders, tally, capUsd, root: o.rootDir })),
      );
      const stored = await storeChanged(i, p.composed, composed, stamp);
      return { post: { ...p, composed, flags: postFlags(p.review, composed.issues, p.assets), ...spentOn(p, m, start, stats) }, frames: stored.frames, changed: stored.changed };
    },

    async review(i, m) {
      const p = i.post;
      const start = m.spent;
      const frames = await framesNow(i, dirOf(i.postId, stampOf()));
      const images = await inspiring(p);
      const stats: CallStats[] = [];
      const review = await call(m, stats, (tally) => engine.reviewPost({ create, charter: p.charter, words: p.words, caption: i.caption, frames, images, tally, capUsd }));
      return { ...p, caption: i.caption, review, firstReview: null, flags: postFlags(review, p.composed.issues, p.assets), ...spentOn(p, m, start, stats) };
    },

    async picture(i, m) {
      const p = i.post;
      const start = m.spent;
      const stamp = stampOf();
      const dir = dirOf(i.postId, stamp);
      await needAssets(p);
      await mkdir(dir, { recursive: true });
      let file: string;
      let source: string;
      if (i.source) {
        const bytes = await (o.fetchImage ?? fetchImageLive)(i.source);
        if (!bytes.length) throw new Error('the picture given is empty');
        const ext = (/\.(png|jpe?g|webp|gif)(?:[?#]|$)/i.exec(i.source)?.[1] ?? 'jpg').toLowerCase();
        file = path.join(dir, `frame-${i.n}-${i.element}.${ext}`);
        await writeFile(file, bytes);
        source = i.source;
      } else {
        // The post's own picture routes, as when the post was made: the photo bank then the open archives (vision
        // picks the best), or the AI picture maker. Their spend is charged to the meter.
        if (!engine.pictures) throw new Error('this worker has no picture finder or maker');
        m.check();
        const tally = createSpendTally();
        const ctx = { root: o.rootDir, outDir: dir, charter: p.charter, postId: i.postId, originalSlides: [], pictures: engine.pictures({ create, tally, capUsd }), spend: new PictureSpend(capUsd), made: new Map() };
        const row = { element: i.element, tool: i.search ? 'photo bank' : 'generate', how: (i.search ?? i.prompt)!, inputs: [], fallback: '', usableWhen: '', okToShow: '' } as AssetRow;
        let made;
        try {
          made = i.search ? await archivePhoto(ctx, row) : await generatedPicture(ctx, row);
        } finally {
          const usd = Math.max(tally.costUsd, ctx.spend.usd);
          if (usd > 0) m.spend(usd);
        }
        if (made.status !== 'ready' || !made.file) throw new Error(i.search ? `no photo found for "${i.search}": ${made.note}` : `the AI picture was not made: ${made.note}`);
        file = made.file;
        source = made.source ?? (i.search ? `photo bank: ${i.search}` : `generated: ${i.prompt}`);
      }
      const assets = swapPicture(p, i.n, i.element, file, source);
      const hand = p.composed.frames.find((f) => f.n === i.n && f.handEdited);
      if (hand) {
        // A hand-edited frame is not drawn by the composer: the new picture's file replaces the old one inside its HTML.
        const old = p.assets.find((a) => a.element === i.element && (a.frame === i.n || a.frame === null) && a.file)?.file;
        if (!old || !hand.html.includes(old)) throw new Error(`frame ${i.n}'s HTML does not show ${i.element}${old ? ` (${old})` : ''}, so its picture cannot be swapped; change it with edit_html`);
        const swapped: Post = { ...p, assets, composed: { ...p.composed, frames: p.composed.frames.map((f) => (f.n === i.n ? { ...f, html: f.html.split(old).join(file) } : f)) } };
        const done = await drawHand({ ...i, post: swapped, draw: [i.n] });
        return { ...done, post: { ...done.post, ...spentOn(p, m, start, []) } };
      }
      const images = await inspiring(p);
      const order = `frame ${i.n}: use the new picture for ${i.element} (\`${file}\`) in place of the old one; keep the frame's words, layout and everything else as it was.`;
      const stats: CallStats[] = [];
      const composed = keepHandEdited(
        p.composed,
        await call(m, stats, (tally) => engine.composePost({ create, charter: p.charter, words: p.words, assets, images, outDir: dir, fixOrders: [order], tally, capUsd, root: o.rootDir })),
      );
      const stored = await storeChanged(i, p.composed, composed, stamp);
      return { post: { ...p, assets, composed, flags: postFlags(p.review, composed.issues, assets), ...spentOn(p, m, start, stats) }, frames: stored.frames, changed: stored.changed };
    },

    drawFrames: (i) => drawHand(i),

    async designFrame(i, m) {
      const p = i.post;
      await needAssets(p);
      const images = await inspiring(p);
      const order = [
        `frame ${i.n}: ${i.brief}`,
        i.current ? `Start from this HTML for frame ${i.n} and change only what is asked:\n${i.current}` : `Draw frame ${i.n} fresh from the brief.`,
        `Keep the frame's words exactly and every picture it shows. The post's look:\n${i.designSystem}`,
        `Change only frame ${i.n}; submit every other frame exactly as it is.`,
      ].join('\n');
      const stats: CallStats[] = [];
      const composed = await call(m, stats, (tally) =>
        engine.composePost({ create, charter: p.charter, words: p.words, assets: p.assets, images, outDir: dirOf(i.postId, stampOf()), fixOrders: [order], tally, capUsd, root: o.rootDir }),
      );
      const frame = composed.frames.find((f) => f.n === i.n);
      if (!frame?.html.trim()) throw new Error(`the composer did not draw frame ${i.n}`);
      return { html: frame.html };
    },

    async images(i) {
      const dir = path.join(o.dataDir, 'revisions', i.postId, 'view');
      await mkdir(dir, { recursive: true });
      const out: string[] = [];
      for (const f of i.frames) {
        const file = path.join(dir, path.basename(f.path));
        if (!(await exists(file))) await writeFile(file, await engine.download(f.path));
        out.push(file);
      }
      return out;
    },
  };
}
