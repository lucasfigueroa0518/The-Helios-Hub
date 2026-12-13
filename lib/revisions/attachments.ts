import type { Attachment } from './kit';

/**
 * The revise verb's attachment check, kept apart from actions.ts so the revise route's handler can use it
 * without reaching the engine's writes (tests/social-hub-scope.test.ts: action handlers stay pure).
 */
export const MAX_ATTACHMENTS = 6;

/** A well-formed attachment list (https only, short ids and names), or null. */
export function parseAttachments(v: unknown): Attachment[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > MAX_ATTACHMENTS) return null;
  const out: Attachment[] = [];
  for (const a of v) {
    const o = a as Record<string, unknown> | null;
    if (!o || typeof o !== 'object') return null;
    if (typeof o.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(o.id)) return null;
    if (o.kind !== 'image' && o.kind !== 'link') return null;
    if (typeof o.url !== 'string' || o.url.length > 2000 || !/^https:\/\//i.test(o.url)) return null;
    if (o.name !== undefined && (typeof o.name !== 'string' || o.name.length > 200)) return null;
    out.push({ id: o.id, kind: o.kind, url: o.url, ...(typeof o.name === 'string' ? { name: o.name } : {}) });
  }
  return out;
}
