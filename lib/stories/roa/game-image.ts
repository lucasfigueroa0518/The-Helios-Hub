/**
 * The web game's copy of a pool image (HUB-HANDOFF §2.3). The pool's own file (`roa/candidates/<imageKey>.jpg`, private,
 * signed for 30 days, its path naming the pool key) is never sent to the website. Each game image is re-encoded here:
 *
 *   crop      4:5, 1080×1350, around the subject the screen found (layout.ts's box, else the pixel read), the way the
 *             Story centres it across; the subject sits as near the middle as the photo allows
 *   strip     sharp writes no EXIF, XMP, ICC, IPTC or C2PA/JUMBF unless asked (no withMetadata / keepIccProfile)
 *   size      quality 82, lowered in steps until the file fits GAME_IMAGE_BYTES, then padded after the JPEG's end
 *             marker to exactly GAME_IMAGE_BYTES. Every game file has the same pixel size and the same byte length, so
 *             neither tells a smooth AI image from a grainy photo. Decoders stop at the end marker; the padding is zeros.
 *   name      a random UUID in the public `roa-game` bucket: nothing in the URL says truth, source, model or pool key
 *
 * The bucket is created once by scripts/roa_game.ts `bucket` (public reads, JPEG only), never during an upload, so a
 * missing bucket fails loudly, as lib/networking/public-feed-storage.ts does for its own.
 */
import { randomBytes, randomUUID } from 'node:crypto';

import sharp from 'sharp';

import { serviceHeaders } from '@/lib/supabase-service-headers';

import { subjectFromPixels } from './layout';
import type { TellBox } from './types';

export const GAME_W = 1080;
export const GAME_H = 1350;
export const GAME_JPEG_QUALITY = 82;
/** The lowest quality tried before a file is refused. */
export const GAME_MIN_QUALITY = 50;
const QUALITY_STEP = 6;
/** Every game file is exactly this long (250 KB): load time counts against the player's 15 s. */
export const GAME_IMAGE_BYTES = 250_000;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round4 = (n: number) => Number(n.toFixed(4));

/** `subject`: the vision box mapped into the copy (fractions of it); absent when the crop came from the pixel guess. */
export type GameBox = { x: number; y: number; w: number; h: number };
export type GameCopy = { jpeg: Buffer; width: number; height: number; focus: { x: number; y: number }; subject?: GameBox; quality: number; encodedBytes: number };

/** A box clipped to 0–1 and rounded; null when too thin to mean anything (under 2% either way). */
export function gameBox(x0: number, y0: number, x1: number, y1: number): GameBox | null {
  const [l, t, r, b] = [clamp(x0, 0, 1), clamp(y0, 0, 1), clamp(x1, 0, 1), clamp(y1, 0, 1)];
  if (r - l < 0.02 || b - t < 0.02) return null;
  const x = round4(l);
  const y = round4(t);
  return { x, y, w: Math.min(round4(r - l), round4(1 - x)), h: Math.min(round4(b - t), round4(1 - y)) };
}
export const boxCentre = (b: GameBox) => ({ x: round4(b.x + b.w / 2), y: round4(b.y + b.h / 2) });


/**
 * The game copy of one stored candidate: 1080×1350 JPEG, no metadata, exactly GAME_IMAGE_BYTES long, and where the
 * subject's centre lands in it (0–1, the website's object-position). Throws when the image cannot be read or will not
 * fit the byte budget at the lowest quality.
 */
export async function gameCopy(src: Buffer, box?: TellBox | null): Promise<GameCopy> {
  const meta = await sharp(src).metadata();
  if (!meta.width || !meta.height) throw new Error('game copy: image has no size');
  const turned = (meta.orientation ?? 1) >= 5;
  const w = turned ? meta.height : meta.width;
  const h = turned ? meta.width : meta.height;
  const subject = box ?? (await subjectFromPixels(src));
  const scale = Math.max(GAME_W / w, GAME_H / h);
  const rw = Math.max(GAME_W, Math.round(w * scale));
  const rh = Math.max(GAME_H, Math.round(h * scale));
  const cx = clamp(subject.x + subject.w / 2, 0, 1) * rw;
  const cy = clamp(subject.y + subject.h / 2, 0, 1) * rh;
  const left = Math.round(clamp(cx - GAME_W / 2, 0, rw - GAME_W));
  const top = Math.round(clamp(cy - GAME_H / 2, 0, rh - GAME_H));
  const mapped = box ? gameBox((box.x * rw - left) / GAME_W, (box.y * rh - top) / GAME_H, ((box.x + box.w) * rw - left) / GAME_W, ((box.y + box.h) * rh - top) / GAME_H) : null;
  const focus = mapped ? boxCentre(mapped) : { x: round4(clamp((cx - left) / GAME_W, 0, 1)), y: round4(clamp((cy - top) / GAME_H, 0, 1)) };
  for (let quality = GAME_JPEG_QUALITY; quality >= GAME_MIN_QUALITY; quality -= QUALITY_STEP) {
    const out = await sharp(src)
      .rotate()
      .resize(rw, rh, { fit: 'fill' })
      .extract({ left, top, width: GAME_W, height: GAME_H })
      .toColourspace('srgb')
      .jpeg({ quality, mozjpeg: true, chromaSubsampling: '4:2:0' })
      .toBuffer();
    if (out.length <= GAME_IMAGE_BYTES) {
      const jpeg = Buffer.concat([out, Buffer.alloc(GAME_IMAGE_BYTES - out.length)]);
      return { jpeg, width: GAME_W, height: GAME_H, focus, ...(mapped ? { subject: mapped } : {}), quality, encodedBytes: out.length };
    }
  }
  throw new Error(`game copy: over ${GAME_IMAGE_BYTES} bytes even at quality ${GAME_MIN_QUALITY}`);
}

/** The JPEG segments a file carries before its image data (APPn markers and their first bytes), for the tests and checks. */
export function jpegSegments(jpeg: Buffer): Array<{ marker: number; tag: string }> {
  const out: Array<{ marker: number; tag: string }> = [];
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return out;
  let i = 2;
  while (i + 4 <= jpeg.length && jpeg[i] === 0xff) {
    const marker = jpeg[i + 1]!;
    if (marker === 0xda || marker === 0xd9) break; // start of scan / end of image
    const len = jpeg.readUInt16BE(i + 2);
    out.push({ marker, tag: jpeg.subarray(i + 4, i + 4 + Math.min(12, len - 2)).toString('latin1') });
    i += 2 + len;
  }
  return out;
}

/** What a game file must not carry: EXIF/XMP (APP1), ICC (APP2), IPTC (APP13), C2PA/JUMBF (APP11), comments. Empty when clean. */
export function metadataProblems(jpeg: Buffer): string[] {
  const out: string[] = [];
  for (const s of jpegSegments(jpeg)) {
    if (s.marker === 0xe1) out.push(s.tag.startsWith('Exif') ? 'EXIF' : 'XMP or other APP1');
    else if (s.marker === 0xe2) out.push('ICC (APP2)');
    else if (s.marker === 0xeb) out.push('C2PA/JUMBF (APP11)');
    else if (s.marker === 0xed) out.push('IPTC (APP13)');
    else if (s.marker === 0xfe) out.push('comment');
    else if (s.marker >= 0xe3 && s.marker <= 0xef && s.marker !== 0xee) out.push(`APP${s.marker - 0xe0}`);
  }
  return out;
}

/* ── The public bucket ───────────────────────────────────────────────── */

export const ROA_GAME_BUCKET = 'roa-game';
/** Storage takes the bare form; a game file never changes (a new image gets a new name). */
export const ROA_GAME_CACHE_CONTROL = 'max-age=31536000';
export const ROA_GAME_BUCKET_SETTINGS = { public: true, allowed_mime_types: ['image/jpeg'], file_size_limit: 1024 * 1024 } as const;

/** A new random object name: nothing about the image in it. */
export const gameObjectPath = () => `${randomUUID()}.jpg`;
/** A new random game image id (the website's question id): `g_` + 16 hex. */
export const gameImageId = () => `g_${randomBytes(8).toString('hex')}`;

export type RoaGameStore = {
  upload(objectPath: string, body: Buffer): Promise<void>;
  remove(objectPaths: string[]): Promise<void>;
  /** The URL anyone can GET the object from. */
  url(objectPath: string): string;
};

export type GameStorageConfig = { baseUrl: string; serviceRole: string; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> };

export function liveGameStorageConfig(): GameStorageConfig {
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!baseUrl || !serviceRole) throw new Error('Supabase Storage is not configured (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)');
  return { baseUrl, serviceRole };
}

const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');
const isRetryable = (status: number) => [408, 429, 500, 502, 503, 504].includes(status);

export function publicGameUrl(baseUrl: string, objectPath: string): string {
  return new URL(`/storage/v1/object/public/${ROA_GAME_BUCKET}/${encodePath(objectPath)}`, baseUrl).toString();
}

export function createRoaGameStore(cfg: GameStorageConfig = liveGameStorageConfig()): RoaGameStore {
  const doFetch = cfg.fetch ?? fetch;
  const sleep = cfg.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  return {
    async upload(objectPath, body) {
      let last = 'upload failed';
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          const res = await doFetch(new URL(`/storage/v1/object/${ROA_GAME_BUCKET}/${encodePath(objectPath)}`, cfg.baseUrl), {
            method: 'POST',
            headers: { ...serviceHeaders(cfg.serviceRole), 'content-type': 'image/jpeg', 'cache-control': ROA_GAME_CACHE_CONTROL, 'x-upsert': 'false' },
            body: body as unknown as BodyInit,
            signal: AbortSignal.timeout(60_000),
          });
          if (res.ok) return;
          const text = (await res.text()).slice(0, 200);
          if (res.status === 404 || /bucket not found/i.test(text)) {
            last = `the ${ROA_GAME_BUCKET} bucket does not exist (${res.status}). Create it with: npx tsx scripts/roa_game.ts bucket`;
            break;
          }
          last = `upload failed (${res.status}): ${text}`;
          if (!isRetryable(res.status)) break;
        } catch (err) {
          last = err instanceof Error ? err.message : String(err);
        }
        if (attempt < 4) await sleep(500 * 2 ** (attempt - 1));
      }
      throw new Error(`${ROA_GAME_BUCKET}/${objectPath}: ${last}`);
    },
    async remove(objectPaths) {
      if (!objectPaths.length) return;
      const res = await doFetch(new URL(`/storage/v1/object/${ROA_GAME_BUCKET}`, cfg.baseUrl), {
        method: 'DELETE',
        headers: { ...serviceHeaders(cfg.serviceRole), 'content-type': 'application/json' },
        body: JSON.stringify({ prefixes: objectPaths }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`remove failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    },
    url: (objectPath) => publicGameUrl(cfg.baseUrl, objectPath),
  };
}

/** Idempotent: creates the public `roa-game` bucket, or makes an existing one public with these settings. Script only. */
export async function ensureRoaGameBucket(cfg: GameStorageConfig = liveGameStorageConfig()): Promise<'created' | 'made_public' | 'already_public'> {
  const doFetch = cfg.fetch ?? fetch;
  const call = (method: string, pathname: string, body?: unknown) =>
    doFetch(new URL(pathname, cfg.baseUrl), {
      method,
      headers: { ...serviceHeaders(cfg.serviceRole), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  const created = await call('POST', '/storage/v1/bucket', { id: ROA_GAME_BUCKET, name: ROA_GAME_BUCKET, ...ROA_GAME_BUCKET_SETTINGS });
  if (created.ok) return 'created';
  const text = await created.text();
  if (!(created.status === 409 || /already exists|duplicate/i.test(text))) throw new Error(`could not create the ${ROA_GAME_BUCKET} bucket (${created.status}): ${text.slice(0, 200)}`);
  const existing = await call('GET', `/storage/v1/bucket/${ROA_GAME_BUCKET}`);
  if (!existing.ok) throw new Error(`could not read the ${ROA_GAME_BUCKET} bucket (${existing.status}): ${(await existing.text()).slice(0, 200)}`);
  if (((await existing.json()) as { public?: boolean }).public === true) return 'already_public';
  const updated = await call('PUT', `/storage/v1/bucket/${ROA_GAME_BUCKET}`, { id: ROA_GAME_BUCKET, ...ROA_GAME_BUCKET_SETTINGS });
  if (!updated.ok) throw new Error(`could not make the ${ROA_GAME_BUCKET} bucket public (${updated.status}): ${(await updated.text()).slice(0, 200)}`);
  return 'made_public';
}
