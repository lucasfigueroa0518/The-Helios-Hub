import type { ContentActions } from '@/lib/publishing/actions/types';
import { parseAttachments } from '@/lib/revisions/attachments';
import type { Vertical } from '@/lib/social-hub/types';

import { contentAction, parseRevise, type Parsed } from '../content-action';

/**
 * `{ vertical, refs, instruction, parentId?, attachments? }`: parseRevise plus the box's attachments
 * (revisions that do anything, G1: images from revision-attachment, or https links).
 */
export function parseReviseWithAttachments(body: unknown, allowed?: readonly Vertical[]): Parsed | null {
  const parsed = parseRevise(body, allowed);
  if (!parsed) return null;
  const raw = (body as { attachments?: unknown } | null)?.attachments;
  const attachments = parseAttachments(raw);
  if (!attachments) return null;
  return attachments.length ? { ...parsed, input: { ...parsed.input, attachments } as Parsed['input'] } : parsed;
}

/**
 * Revise (Targeted Revisions): queue one box message on a post in the person's own words; the social worker runs it. Body: `{ vertical, refs, instruction, parentId?, attachments? }` (parentId answers the question an earlier request asked).
 * Unreachable (404) while the `revise` flag is off.
 */
export function reviseContent(actions: () => Promise<Record<Vertical, ContentActions>>) {
  return contentAction({ flag: 'revise', verb: 'revise', actions, parse: parseReviseWithAttachments });
}
