import type { ActionFn, ContentActions } from '@/lib/publishing/actions/types';
import { isUuid, type ActionSpec } from '@/lib/social-hub/action-route';
import type { Vertical } from '@/lib/social-hub/types';

import { parseTarget, type Parsed } from '../content-action';

/** `{ vertical, refs, messageId }` (the box also sends `target`, its refs again; ignored). */
export function parseOkRevision(body: unknown): Parsed | null {
  const b = body as { vertical?: unknown; refs?: unknown; messageId?: unknown } | null;
  const parsed = parseTarget(b ? { vertical: b.vertical, refs: b.refs } : null);
  if (!parsed || !isUuid(b?.messageId)) return null;
  return { vertical: parsed.vertical, target: parsed.target, input: { messageId: b!.messageId as string } };
}

/**
 * OK a revision waiting on its cost estimate (revisions that do anything, CONTRACT §5.3): the worker resumes it
 * from where it paused. Body: `{ vertical, refs, messageId }`. Unreachable (404) while the `revise` flag is off.
 */
export function okRevisionContent(actions: () => Promise<Record<Vertical, ContentActions>>): ActionSpec<Parsed> {
  return {
    flag: 'revise',
    parse: parseOkRevision,
    scope: ({ vertical }) => vertical,
    run: async ({ vertical, target, input }, ctx) => {
      const verb = ((await actions())[vertical] as ContentActions & { okRevision?: ActionFn }).okRevision;
      if (!verb) return { ok: false, note: `${vertical} has no okRevision here; use its own page.`, status: 409 };
      return verb(target, ctx.email, input);
    },
  };
}
