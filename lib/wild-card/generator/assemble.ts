/**
 * Draft → Charter (generator-contract.md §5; generator.md G11, G13). Code copies what the brief
 * decided, word for word: the title, idea, CTA and notes for the maker always; the hook, borrowed
 * trick and format unless the draft replaced them (then `replaced: true`). Facts: the kept brief
 * facts in the brief's order, then the architect's added ones. Every other section comes from the
 * draft unchanged. The change note goes in its own object, never into the charter.
 */
import type { Brief } from '@/lib/wild-card/ideator/types';

import type { ChangeNote, Charter, CharterDraft, CharterFact, Held } from './types';

const held = <T>(briefValue: T, replacement: T | null): Held<T> => (replacement === null ? { value: briefValue, replaced: false } : { value: replacement, replaced: true });

export function assembleCharter(draft: CharterDraft, brief: Brief, meta: { createdAt: string; model: string }): { charter: Charter; changeNote: ChangeNote } {
  const id = `${brief.id}-charter`;
  const keep = new Set(draft.facts.keep);
  const facts: CharterFact[] = [
    ...brief.facts.flatMap((f, i) => (keep.has(i + 1) ? [{ claim: f.claim, sourceUrl: f.sourceUrl, from: 'brief' as const }] : [])),
    ...draft.facts.added.map((f) => ({ claim: f.claim, sourceUrl: f.sourceUrl, from: 'architect' as const })),
  ];
  const charter: Charter = {
    id,
    briefId: brief.id,
    cardPostId: brief.cardPostId,
    createdAt: meta.createdAt,
    model: meta.model,
    glance: {
      title: brief.title,
      idea: brief.idea,
      hook: held(brief.hook, draft.replace.hook),
      borrowedTrick: held(brief.borrowedTrick, draft.replace.borrowedTrick),
      format: held(brief.format, draft.replace.format),
      cta: brief.cta,
      facts,
      useOfPost: draft.glance.useOfPost,
      borrowed: draft.glance.borrowed,
      ours: draft.glance.ours,
      forTheMaker: brief.forTheMaker ?? '',
    },
    frames: draft.frames,
    direction: draft.direction,
    limits: draft.limits,
    assets: draft.assets,
    checks: draft.checks,
  };
  return { charter, changeNote: { charterId: id, entries: draft.changeNote } };
}
