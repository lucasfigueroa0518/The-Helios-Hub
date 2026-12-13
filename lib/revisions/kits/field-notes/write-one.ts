/**
 * One tip slide through the type's own Writer (lib/field-notes/write: the same system prompt, tool, model and
 * parser), for `write` (a brief from the reviewer) and `swap_item` (a new tip). The request is the Writer's own
 * (`buildWriterRequest`: tools and system cached, the tip as the suffix); the reviewer's brief and the slide's
 * current words are added to the uncached suffix only. Then the free numeral check (write/gates numeralFactCheck):
 * a number or command the source does not hold fails it (hard).
 */
import type Anthropic from '@anthropic-ai/sdk';

import { callTool, type FieldNotesClient } from '@/lib/field-notes/write/client';
import { numeralFactCheck, tipsSourceText } from '@/lib/field-notes/write/gates';
import { parseWriterOutput } from '@/lib/field-notes/write/parse';
import { buildWriterRequest, WRITER_TOOL_NAME } from '@/lib/field-notes/write/prompts';
import type { DraftSlide } from '@/lib/field-notes/write/types';
import type { Tip } from '@/lib/field-notes/types';

/** The model sees the tip by a short label, as writePost does (a model mixes up long ids). */
const LABEL = 'tip-1';

export function buildOneTipRequest(tip: Tip, o: { brief?: string; current?: Pick<DraftSlide, 'headline' | 'body' | 'name' | 'tryIt'> }): Anthropic.MessageCreateParamsNonStreaming {
  const req = buildWriterRequest([{ ...tip, id: LABEL }]);
  const extra = [
    'This request is a revision of one slide of a post that already exists: write the one slide for this tip.',
    o.current ? `The slide as it stands:\n${JSON.stringify(o.current, null, 2)}` : '',
    o.brief ? `The reviewer's request for this slide (follow it within the rules above; facts still come only from the source):\n${o.brief}` : '',
  ].filter(Boolean).join('\n\n');
  const first = req.messages[0]!;
  const content = Array.isArray(first.content) ? first.content : [{ type: 'text' as const, text: String(first.content) }];
  return { ...req, messages: [{ role: 'user', content: [...content, { type: 'text', text: extra }] }] };
}

export type OneTipResult = { ok: true; slide: Omit<DraftSlide, 'tipId'> } | { ok: false; reason: string };

export async function writeOneTip(client: FieldNotesClient, tip: Tip, o: { brief?: string; current?: Pick<DraftSlide, 'headline' | 'body' | 'name' | 'tryIt'> } = {}): Promise<OneTipResult> {
  const r = await callTool(client, buildOneTipRequest(tip, o), WRITER_TOOL_NAME);
  if (!r.ok) return r;
  const parsed = parseWriterOutput(r.input, [LABEL]);
  if (!parsed.ok) return { ok: false, reason: `the Writer's answer was invalid: ${parsed.problems.join('; ')}` };
  const slide = parsed.draft.slides[0];
  if (!slide) return { ok: false, reason: `the Writer could not support this tip from its source (${parsed.skipped[0]?.missing ?? 'no reason given'})` };
  const fact = await numeralFactCheck({ draft: { slides: [{ ...slide, tipId: tip.id }] }, sourceText: tipsSourceText([tip]) });
  if (!fact.ok) return { ok: false, reason: `the fact check failed: ${fact.problems.join('; ')}` };
  const { tipId: _label, ...rest } = slide;
  return { ok: true, slide: rest };
}
