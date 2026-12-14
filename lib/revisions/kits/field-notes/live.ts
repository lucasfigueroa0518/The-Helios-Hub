/**
 * Live dependencies of the Field Notes kit, loaded only when a live tool runs. Reuses the type's own planner and
 * renderer (lib/field-notes/render: planSlide with face detection, the reframe passed as `prepared`, renderSlide in
 * headless Chromium), the photo bank and the slide bucket, as lib/field-notes/live.ts wires them for the worker.
 * No model is called here.
 */
import type { SlideInput, SlideLayout } from '@/lib/field-notes/render/layout';
import type { Reframe } from '@/lib/field-notes/render/photo';
import type { Query } from '@/lib/social/store/pg';

import type { DrawOptions, DrawnSlide } from '../field-notes';

/** The photo as planSlide prepares it (oriented, bounded), cropped at `frame` (the reframe code, render/photo.ts). */
async function prepared(input: SlideInput, frame?: Reframe) {
  const [{ default: sharp }, { preparePhoto }] = await Promise.all([import('sharp'), import('@/lib/field-notes/render/photo')]);
  const bounded = await sharp(input.photo).rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 95 }).toBuffer();
  return preparePhoto(bounded, frame);
}

async function plan(input: SlideInput, o: { frame?: Reframe; darkenCap: number }, browser: import('playwright').Browser): Promise<SlideLayout> {
  const [{ planSlide }, { createMediaPipeDetectFaces }] = await Promise.all([import('@/lib/field-notes/render/layout'), import('@/lib/field-notes/render/faces')]);
  return planSlide(input, { detectFaces: createMediaPipeDetectFaces(browser), darkenCap: o.darkenCap, prepared: await prepared(input, o.frame) });
}

export async function livePlanSlide(input: SlideInput, o: { frame?: Reframe; darkenCap: number }) {
  const { withBrowser } = await import(/* webpackIgnore: true */ '@/lib/field-notes/render/render');
  const layout = await withBrowser((browser) => plan(input, o, browser));
  return { placementFailed: layout.placementFailed, ...(layout.failReason ? { failReason: layout.failReason } : {}) };
}

export async function liveDrawSlide(input: SlideInput, o: DrawOptions): Promise<DrawnSlide> {
  const [{ withBrowser, renderSlide }, { darkenPhoto }, { OFF_BLACK_HEX }] = await Promise.all([
    // Worker only (tsx): kept out of the web bundle, which forbids react-dom/server (SlideView).
    import(/* webpackIgnore: true */ '@/lib/field-notes/render/render'),
    import('@/lib/field-notes/render/darken'),
    import('@/lib/field-notes/render/contrast'),
  ]);
  return withBrowser(async (browser) => {
    let layout = await plan(input, o, browser);
    // A darkening set by hand replaces the planner's choice (the zone stays the planner's).
    if (o.darken !== undefined) {
      const photo = await darkenPhoto(layout.basePhoto, layout.darken, o.darken);
      layout = { ...layout, photo, darken: { ...layout.darken, value: o.darken }, blocks: layout.blocks.map((b) => ({ ...b, darken: o.darken! })) };
    }
    // Hand lines the planner writes itself (cover, follow) take the slide's own words when they were changed.
    if (o.texts) layout = { ...layout, blocks: layout.blocks.map((b) => (o.texts![b.role] && b.text !== o.texts![b.role] ? { ...b, text: o.texts![b.role]! } : b)) };
    if (o.textColor === 'off_black') layout = { ...layout, blocks: layout.blocks.map((b) => ({ ...b, fill: 'off_black', color: OFF_BLACK_HEX })) };
    const r = await renderSlide(layout, { browser });
    return {
      jpeg: r.jpeg,
      blocks: layout.blocks.map((b) => ({ role: b.role, text: b.text, region: b.region, fill: b.fill, darken: b.darken })),
      placementFailed: layout.placementFailed,
      ...(layout.failReason ? { failReason: layout.failReason } : {}),
      problems: r.problems,
    };
  });
}

/** One slide as the template draws it (planned the way liveDrawSlide plans it, never screenshotted), with its photo and logo data URIs. */
export async function liveSlideHtml(input: SlideInput, o: DrawOptions): Promise<{ html: string; photo: string; logo: string | null }> {
  const [{ withBrowser }, { buildSlideHtml }, { darkenPhoto }, { OFF_BLACK_HEX }] = await Promise.all([
    import(/* webpackIgnore: true */ '@/lib/field-notes/render/render'),
    import(/* webpackIgnore: true */ '@/lib/field-notes/render/SlideView'),
    import('@/lib/field-notes/render/darken'),
    import('@/lib/field-notes/render/contrast'),
  ]);
  const layout = await withBrowser(async (browser) => {
    let l = await plan(input, o, browser);
    if (o.darken !== undefined) {
      const photo = await darkenPhoto(l.basePhoto, l.darken, o.darken);
      l = { ...l, photo, darken: { ...l.darken, value: o.darken }, blocks: l.blocks.map((b) => ({ ...b, darken: o.darken! })) };
    }
    if (o.texts) l = { ...l, blocks: l.blocks.map((b) => (o.texts![b.role] && b.text !== o.texts![b.role] ? { ...b, text: o.texts![b.role]! } : b)) };
    if (o.textColor === 'off_black') l = { ...l, blocks: l.blocks.map((b) => ({ ...b, fill: 'off_black', color: OFF_BLACK_HEX })) };
    return l;
  });
  return { html: await buildSlideHtml(layout), photo: `data:image/jpeg;base64,${layout.photo.jpeg.toString('base64')}`, logo: layout.logo ? await liveLogoSrc() : null };
}

/** The Helios logo as a data URI, as the slide view embeds it. */
export async function liveLogoSrc(): Promise<string> {
  const [{ promises: fsp }, path, { LOGO_FILE }] = await Promise.all([import('node:fs'), import('node:path'), import(/* webpackIgnore: true */ '@/lib/field-notes/render/SlideView')]);
  return `data:image/png;base64,${(await fsp.readFile(path.join(process.cwd(), LOGO_FILE))).toString('base64')}`;
}

export async function livePhotoBytes(q: Query, photoId: string): Promise<Buffer> {
  const [{ mediaBucket }, { PHOTO_BANK_BUCKET }] = await Promise.all([import('@/lib/media-bucket'), import('@/lib/media-library/types')]);
  const { rows } = await q(`SELECT master_path FROM media_library.photos WHERE id::text = $1`, [photoId]);
  const path = rows[0]?.master_path as string | undefined;
  if (!path) throw new Error(`photo ${photoId} has no stored file`);
  return mediaBucket(PHOTO_BANK_BUCKET).download(path);
}

/** A person-supplied photo (G1): https only, private addresses refused, size capped. */
export async function liveFetchImage(url: string): Promise<Buffer> {
  const { assertPublicUrl } = await import('@/lib/net/public-url');
  if (!/^https:\/\//i.test(url)) throw new Error('a photo link must be https');
  await assertPublicUrl(url);
  // Redirects are not followed: a hop could lead to a private address the check above never saw.
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`the photo link answered ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 25_000_000) throw new Error('the photo is over 25 MB');
  return buf;
}

export async function liveUpload(objectPath: string, body: Buffer): Promise<void> {
  const [{ mediaBucket }, { SLIDE_BUCKET }] = await Promise.all([import('@/lib/media-bucket'), import('@/lib/social/overnight/config')]);
  await mediaBucket(SLIDE_BUCKET).upload(objectPath, body, 'image/jpeg');
}

export async function liveSign(objectPath: string): Promise<string> {
  const [{ mediaBucket }, { SLIDE_BUCKET }] = await Promise.all([import('@/lib/media-bucket'), import('@/lib/social/overnight/config')]);
  return mediaBucket(SLIDE_BUCKET).sign(objectPath, 600);
}
