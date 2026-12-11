/**
 * Draft → Charter (generator-contract.md §5, build-2-contract.md §5; generator.md G11, G13, G29).
 * Code copies what the brief decided, word for word: the title, idea, claim, cover line, hook, borrowed
 * trick, format, working factors, CTA and notes for the maker; the claim's proof is renumbered to the
 * charter's facts (G48, G49). Facts: the kept brief facts in the brief's order, then
 * the architect's added ones. The carry, what the caption carries and every other section come from
 * the draft unchanged. The change note goes in its own object, never into the charter.
 */
import type { Brief } from '@/lib/wild-card/ideator/types';

import type { ChangeNote, Charter, CharterDraft, CharterFact } from './types';

export function assembleCharter(draft: CharterDraft, brief: Brief, meta: { createdAt: string; model: string }): { charter: Charter; changeNote: ChangeNote } {
  const id = `${brief.id}-charter`;
  const keep = new Set(draft.facts.keep);
  const facts: CharterFact[] = [
    ...brief.facts.flatMap((f, i) => (keep.has(i + 1) ? [{ claim: f.claim, sourceUrl: f.sourceUrl, from: 'brief' as const }] : [])),
    ...draft.facts.added.map((f) => ({ claim: f.claim, sourceUrl: f.sourceUrl, from: 'architect' as const })),
  ];
  const keptBrief = brief.facts.map((_, i) => i + 1).filter((n) => keep.has(n));
  const charter: Charter = {
    id,
    briefId: brief.id,
    cardPostId: brief.cardPostId,
    createdAt: meta.createdAt,
    model: meta.model,
    glance: {
      title: brief.title,
      idea: brief.idea,
      hook: brief.hook,
      borrowedTrick: brief.borrowedTrick,
      format: brief.format,
      cta: brief.cta,
      facts,
      factors: (brief.factors ?? []).map((f) => ({ ...f })),
      useOfPost: draft.glance.useOfPost,
      borrowed: draft.glance.borrowed,
      ours: draft.glance.ours,
      carry: draft.glance.carry,
      captionCarries: draft.glance.captionCarries,
      forTheMaker: brief.forTheMaker ?? '',
      ourClaim: brief.ourClaim ?? '',
      proof: brief.proof ? keptBrief.indexOf(brief.proof) + 1 : 0,
      cover: brief.cover ?? '',
    },
    frames: draft.frames,
    direction: draft.direction,
    limits: draft.limits,
    assets: draft.assets,
    checks: draft.checks,
  };
  return { charter, changeNote: { charterId: id, entries: draft.changeNote } };
}
