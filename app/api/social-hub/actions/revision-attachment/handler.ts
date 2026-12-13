import { randomUUID } from 'node:crypto';

import type { Attachment } from '@/lib/revisions/kit';
import { actionEnabled, SOCIAL_HUB_FLAGS, type HubFlags } from '@/lib/social-hub/flags';

/**
 * Something attached in the revision box (revisions that do anything, G1): an image upload (multipart field
 * `file`) or a link (JSON `{ url }`). Answers `{ ok: true, attachment }`; the box sends the attachment along
 * with its `revise`. Images go to the hub's private photo-bank bucket (where hub photos already live) under
 * `revision-attachments/`, and the attachment's url is a signed link the revision run can fetch. Unreachable
 * (404) while the `revise` flag is off; needs a session.
 */
/**
 * 4 MB: Vercel refuses a request body over 4.5 MB before this handler runs (with a non-JSON 413), and the model
 * takes at most 5 MB per image. The box checks the same size first (lib/revisions/box-state.ts).
 */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
/** How long an uploaded image's signed link lasts (a revision runs within minutes; an OK can take days, and a resume after an OK re-signs it, lib/revisions/agent.ts). */
export const ATTACHMENT_LINK_SECONDS = 14 * 24 * 60 * 60;
const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

export type AttachmentEnv = {
  flags?: HubFlags;
  session: () => Promise<{ email: string } | null>;
  upload: (objectPath: string, body: Buffer, contentType: string) => Promise<void>;
  sign: (objectPath: string, expiresIn: number) => Promise<string>;
  newId?: () => string;
  now?: () => Date;
};

const json = (body: Record<string, unknown>, status: number) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });
const cleanName = (n: unknown) => (typeof n === 'string' ? n.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200) : '');

export function revisionAttachment(env: AttachmentEnv): (req: Request) => Promise<Response> {
  return async function POST(req: Request): Promise<Response> {
    if (!actionEnabled('revise', env.flags ?? SOCIAL_HUB_FLAGS)) return json({ ok: false, note: 'This action is turned off.' }, 404);
    const session = await env.session();
    if (!session) return json({ ok: false, note: 'Unauthorized' }, 401);
    // A cross-site page must not be able to upload into the hub with the person's cookie.
    if ((req.headers.get('sec-fetch-site') ?? '').toLowerCase() === 'cross-site') return json({ ok: false, note: 'Forbidden' }, 403);
    const id = (env.newId ?? randomUUID)();
    const type = (req.headers.get('content-type') ?? '').toLowerCase();

    if (type.startsWith('application/json')) {
      const b = (await req.json().catch(() => null)) as { url?: unknown; name?: unknown } | null;
      const url = typeof b?.url === 'string' ? b.url.trim() : '';
      let parsed: URL | null = null;
      try {
        parsed = url.length <= 2000 ? new URL(url) : null;
      } catch {
        parsed = null;
      }
      if (!parsed || parsed.protocol !== 'https:') return json({ ok: false, note: 'Paste a full https link.' }, 400);
      const name = cleanName(b?.name) || parsed.hostname;
      const attachment: Attachment = { id, kind: 'link', url: parsed.toString(), name };
      return json({ ok: true, attachment }, 200);
    }

    if (type.startsWith('multipart/form-data')) {
      const form = await req.formData().catch(() => null);
      const file = form?.get('file');
      if (!file || typeof file === 'string') return json({ ok: false, note: 'Choose an image to attach.' }, 400);
      const ext = IMAGE_TYPES[file.type.toLowerCase()];
      if (!ext) return json({ ok: false, note: 'Attach a PNG, JPEG, WebP or GIF image.' }, 400);
      if (file.size > MAX_IMAGE_BYTES) return json({ ok: false, note: 'That image is over 4 MB. Try a smaller one, or a screenshot of it.' }, 400);
      const month = (env.now?.() ?? new Date()).toISOString().slice(0, 7);
      const objectPath = `revision-attachments/${month}/${id}.${ext}`;
      try {
        await env.upload(objectPath, Buffer.from(await file.arrayBuffer()), file.type.toLowerCase());
        const url = await env.sign(objectPath, ATTACHMENT_LINK_SECONDS);
        const attachment: Attachment = { id, kind: 'image', url, name: cleanName(file.name) || `image.${ext}` };
        return json({ ok: true, attachment }, 200);
      } catch (e) {
        console.error('[revisions] attachment upload failed:', e instanceof Error ? e.message : e);
        return json({ ok: false, note: 'Couldn’t store that image. Try again in a moment.' }, 502);
      }
    }
    return json({ ok: false, note: 'Send an image (multipart) or a link (JSON).' }, 415);
  };
}
