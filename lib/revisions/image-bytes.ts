/**
 * What a file's bytes really are, read from its first bytes (magic numbers), never from its name. The Messages API
 * takes PNG, JPEG, GIF and WebP only, and one image it can't read fails the whole request (live 2026-12-13, revision
 * c1b53e9e-b8ed: "The file format is invalid or unsupported", media_processing_failed, after a view). So a picture is
 * sent only when its bytes are one of those four, under the media type its bytes say; anything else (a video, an
 * empty or cut-off download, an error page saved under a picture's name, AVIF or HEIC) is converted when sharp can
 * read it, else left out with a plain note.
 */
import fs from 'node:fs';

import sharp from 'sharp';

/** The four image types the Messages API accepts. */
export type ApiImageType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';

/** What the first bytes of a file say it is. */
export type Sniffed = { kind: 'image'; type: ApiImageType } | { kind: 'other_image'; type: string } | { kind: 'video' } | { kind: 'unknown' };

const at = (buf: Buffer, off: number, ascii: string) => buf.length >= off + ascii.length && buf.toString('latin1', off, off + ascii.length) === ascii;

/** The ISO-BMFF brands that are still pictures (AVIF, HEIF/HEIC), not video. */
const PICTURE_BRANDS = /^(avif|avis|heic|heix|heim|heis|hevc|hevx|mif1|msf1)$/;

export function sniffImage(buf: Buffer): Sniffed {
  if (buf.length >= 8 && buf[0] === 0x89 && at(buf, 1, 'PNG\r\n\x1a\n')) return { kind: 'image', type: 'image/png' };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: 'image', type: 'image/jpeg' };
  if (at(buf, 0, 'GIF87a') || at(buf, 0, 'GIF89a')) return { kind: 'image', type: 'image/gif' };
  if (at(buf, 0, 'RIFF') && at(buf, 8, 'WEBP')) return { kind: 'image', type: 'image/webp' };
  if (at(buf, 4, 'ftyp')) {
    const brand = buf.length >= 12 ? buf.toString('latin1', 8, 12) : '';
    return PICTURE_BRANDS.test(brand) ? { kind: 'other_image', type: brand === 'avif' || brand === 'avis' ? 'image/avif' : 'image/heic' } : { kind: 'video' };
  }
  // WebM / Matroska (EBML), MPEG transport stream, AVI.
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return { kind: 'video' };
  if (at(buf, 0, 'RIFF') && at(buf, 8, 'AVI ')) return { kind: 'video' };
  if (buf.length >= 189 && buf[0] === 0x47 && buf[188] === 0x47) return { kind: 'video' };
  if (at(buf, 0, 'II*\0') || at(buf, 0, 'MM\0*')) return { kind: 'other_image', type: 'image/tiff' };
  if (at(buf, 0, 'BM')) return { kind: 'other_image', type: 'image/bmp' };
  return { kind: 'unknown' };
}

/** What the bytes are, in a few plain words, for a note on a picture left out. */
export function describeBytes(buf: Buffer): string {
  if (!buf.length) return 'an empty file';
  const s = sniffImage(buf);
  if (s.kind === 'video') return 'a video, not a picture';
  if (s.kind === 'other_image') return `a ${s.type.slice(6).toUpperCase()} picture, which the model does not take`;
  if (s.kind === 'image') return `a ${s.type.slice(6).toUpperCase()} picture that could not be read (cut off or damaged)`;
  return 'not a picture (an unknown or cut-off file)';
}

export type ApiImage = { data: string; media_type: ApiImageType };
export type ApiImageOut = { ok: true; image: ApiImage } | { ok: false; note: string };

/**
 * An image the way the model can take it: decoded by sharp and re-encoded as a JPEG with its long edge at most
 * `longEdge`, so the bytes always match the media type. sharp reads AVIF, HEIC, TIFF and the rest too (converted), and
 * a cut-off PNG or JPEG decodes to what arrived. What sharp can't decode at all is never sent as it is, even under a
 * picture's name or magic bytes (a PNG header with nothing after it fails the request just the same): it is left out
 * with a plain note.
 */
export async function toApiImage(buf: Buffer, o: { longEdge: number }): Promise<ApiImageOut> {
  if (!buf.length) return { ok: false, note: 'left out: an empty file' };
  if (sniffImage(buf).kind === 'video') return { ok: false, note: 'left out: a video, not a picture' };
  try {
    // failOn 'none': a cut-off JPEG or PNG still decodes to what arrived, and goes as a whole, valid JPEG.
    const out = await sharp(buf, { failOn: 'none' })
      .rotate()
      .resize({ width: o.longEdge, height: o.longEdge, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 85 })
      .toBuffer();
    return { ok: true, image: { data: out.toString('base64'), media_type: 'image/jpeg' } };
  } catch {
    return { ok: false, note: `left out: ${describeBytes(buf)}` };
  }
}

/** True when the bytes are a picture the model can take as they are, or one sharp converts (AVIF, HEIC, TIFF). */
export async function isPicture(buf: Buffer): Promise<boolean> {
  const s = sniffImage(buf);
  if (s.kind === 'image') return true;
  if (s.kind !== 'other_image') return false;
  try {
    await sharp(buf, { failOn: 'none' }).metadata();
    return true;
  } catch {
    return false;
  }
}

/** True when `file` exists and its bytes start as a PNG, JPEG, GIF or WebP (a grabbed still that really was written). */
export function isPictureFile(file: string): boolean {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(16);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    return sniffImage(buf.subarray(0, n)).kind === 'image';
  } catch {
    return false;
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}
