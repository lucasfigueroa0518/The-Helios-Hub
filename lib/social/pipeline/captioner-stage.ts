/**
 * The `captioner` stage for runDay (social-captions redesign, 2026-10-19),
 * after the Editor and before the Fact-checker:
 *
 *   captioner (news only) → caption + code-written caption_read on the draft
 *
 * Caption voice (2026-12-13): the Jev build-fit call, the build-line ceiling
 * and the closings log are gone. The Helios line is code-written
 * (heliosLine('carousels', story id)), so a fresh-caption rerun keeps it. The
 * two parts stay separate until the mechanical stage joins them.
 */
import { runCaptioner, type CaptionParts } from '@/lib/social/captioner/captioner';
import type { StageModelConfig } from '@/lib/social/pipeline/models';
import type { MessagesCreate } from '@/lib/social/reporter/reporter';
import { fillDraft } from '@/lib/social/writer/draft';
import type { StructuredResult } from '@/lib/social/writer/structured-call';

import type { PipelineStages } from './stages';

/** What one captioner run returned, for the run report. */
export type CaptionerRun = StructuredResult<CaptionParts>;

export type CaptionerStageDeps = {
  create: MessagesCreate;
  config?: StageModelConfig;
  onResult?: (storyId: string, r: CaptionerRun) => void;
};

export function createCaptionerStage(deps: CaptionerStageDeps): PipelineStages['caption'] {
  return async (draft, brief) => {
    const r = await runCaptioner(brief.parsed, draft, draft.storyId, { create: deps.create, config: deps.config });
    deps.onResult?.(draft.storyId, r);
    if (!r.ok) return { ok: false, reasonCode: r.reason, detail: r.detail, costUsd: r.costUsd };
    const submission = { ...draft.submission, caption: r.value.news, caption_read: r.value.read };
    return { ok: true, value: { storyId: draft.storyId, submission, filled: fillDraft(submission, brief.parsed) }, costUsd: r.costUsd };
  };
}
