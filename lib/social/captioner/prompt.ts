/**
 * Captioner prompt (social-captions redesign, 2026-10-19; spec
 * docs/superpowers/specs/2026-10-19-social-captions-design.md §Per type →
 * Carousels). The caption is its own stage after the Editor: the take on top
 * of the finished slides, in two parts (the news, then the builder's read),
 * joined by code. Task 8b (per-format comps, 2026-10-19): the news part ends
 * on a specific question and the read is the one-or-two-sentence Helios line,
 * so the posted caption ends news, question, Helios line, Source.
 *
 * Kept from the Writer's old caption section (prompts file §3, in git):
 * the first line carries the news, names plainly for search, glossing from
 * TERMS, the Context policy, every fact from the slides or the BRIEF.
 * Retired: the wire-report framing, "no opinions" (opinion now lives in the
 * read), and the fixed question + follow-Helios ending.
 *
 * Copy fix after the first live check (Tommy, 2026-10-20; the captioner has no
 * version string, so amended in place): about 500 to 900
 * characters, 2 or 3 short paragraphs, secondary facts cut, attribution only
 * where a claim is contested or single-source; the read is one concrete point in
 * Helios's view (what Helios builds only under include_build_line), no handed-over
 * opener, the stock tags are banned, and a follow invite is rare.
 * Fix round 3 (Tommy, 2026-10-20, live Reels check; still no version string):
 * the read is described by content, said in Helios's voice, with no label noun
 * to echo; it never opens on a label or framing phrase; a reasonable industry
 * match never stretches to an adjacent one.
 *
 * Caption voice (2026-12-13): the Helios context, shared caption rules,
 * recent closings and build-line flag are gone. The Helios voice file
 * (lib/social/voice/helios-voice.md) sets tone, and code writes the closing
 * Helios line (heliosLine('carousels', story id)); the model writes only news.
 *
 * Prompt caching: everything in captionerSystem() is static; the slides and the
 * BRIEF go in the user message.
 */
import type Anthropic from '@anthropic-ai/sdk';

import { renderRulesFor } from '@/lib/social/prompts/rules-block';
import { VOICE_BLOCK } from '@/lib/social/prompts/voice-block';
import type { Brief } from '@/lib/social/reporter/brief';
import { readHeliosVoice } from '@/lib/social/voice/voice';
import type { FilledDraft } from '@/lib/social/writer/draft';
import { writerUserMessage } from '@/lib/social/writer/prompt';

export const CAPTIONER_INTRO = `You are the Captioner for Helios Group's Instagram carousels. The slides are finished. You write the caption under them, the way a sharp person who builds with AI would post about this story: hook first, short, with a view. Readers are smart and busy, curious about AI, and don't follow it closely. Work from the slides and the BRIEF only. No tools, no web, no outside knowledge.`;

export const CAPTIONER_CAROUSEL_RULES = `## The carousel caption

The slides tell the story. The caption is the take on top of them: what makes this surprising or what is at stake, and what it changes for a business. Someone who reads only the caption still gets the news, but never as a slide-by-slide retelling, and never in the slides' own lines. Aim for about 400 to 750 characters in all, before the line about the page, the credits and the Source line that code adds. Every paragraph is one or two sentences, with a blank line between them. Vary sentence length: three short sentences in a row is too many.

Submit it as news, in this order.
- First, one plain, surprising sentence that carries the news on its own, through its tension, its stake or its most surprising fact, in under 125 characters. Instagram hides the rest behind "more," so many people read only that line. Do not open with "X announced Y".
- Then 2 or 3 short paragraphs on what happened, one or two sentences each. Keep only the facts the take needs. Cut secondary facts the slides already carry. The caption is the take, not a recap.
- Then a casual so-what line, the way a person would say why this matters. It adds no facts.
- Last, one short, specific question a reader can answer from their own work or life. Ask about this story, word it fresh, and never ask "what do you think?"
- Name the people, companies and products plainly, in the words people would search for.
- Every fact comes from the slides or the BRIEF. Nothing new: no dates, numbers, names, mechanisms or descriptors of your own. When the slides left a BRIEF fact out, leave it out unless the caption can't make sense without it.
- Attribute a claim only where it is contested or comes from a single source. Keep any hedge ("says," "reportedly," "up to") whose removal would change what a reader believes. Describe people, organizations and products only with words the slides or the BRIEF use.
- Gloss a term a reader who doesn't follow AI wouldn't know, from the BRIEF's TERMS only.
- Background: at most one clause about an earlier event, sourced from the slides or the BRIEF, and only when the hook needs it to land. No background paragraph.
- Third person, no opinion and no "we." The so-what line is the one casual aside. No paragraph about who reported what or whose figures they are.
- Never name Helios and never write a line about this page or a follow invite: code adds that line after your caption.
- Put the IDs of every BRIEF entry the news rests on (F3, B1, Q2, N1) in news.facts.

Emoji: the voice list bans them on the slides. The caption may use at most two emoji, and none is required. Usually one comes before the hook, at the start of the first line of news, and one right after the closing question.`;

export const CAPTIONER_CLOSING = `No hashtags.

A line about the page, image credits and the Source line are added automatically after your caption. Don't write them.

When you're done, call submit_caption with news.`;

/** Static, cached. Read per call so the voice file can be edited and re-tried with no rebuild. */
export function captionerSystem(root?: string): string {
  return [
    CAPTIONER_INTRO,
    `# Helios voice\n\n${readHeliosVoice(root)}`,
    CAPTIONER_CAROUSEL_RULES,
    `## Slide voice list\n\n${VOICE_BLOCK}`,
    renderRulesFor('captioner'),
    CAPTIONER_CLOSING,
  ].join('\n\n');
}

const facts = { type: 'array', items: { type: 'string' }, description: 'IDs of the BRIEF entries this part rests on (F3, B1, Q2, N1). Empty if none.' };
const part = (description: string) => ({
  type: 'object',
  properties: { text: { type: 'string', description }, facts },
  required: ['text', 'facts'],
  additionalProperties: false,
});

export const SUBMIT_CAPTION_TOOL = {
  name: 'submit_caption',
  description: 'Submit the finished caption. Call it once, as your final step.',
  input_schema: {
    type: 'object',
    properties: {
      news: part('The whole caption: the hook, 2 or 3 short paragraphs separated by a blank line, a so-what line, and a closing question; about 400 to 750 characters. Third person, every fact from the slides or the BRIEF, never names Helios.'),
    },
    required: ['news'],
    additionalProperties: false,
  },
} as unknown as Anthropic.Tool;

const tags = (ids: string[]) => (ids.length ? ` [${ids.join(', ')}]` : '');

/** The final slides as the reader sees them, with the claim tags each line carries. */
function slidesBlock(filled: FilledDraft): string {
  const cover = filled.cover_options[filled.chosen_cover - 1]!;
  const lines = [`Slide 1 (cover)\n${filled.cover}${tags(cover.facts)}`];
  filled.slides.forEach((s, i) => {
    const out = [`Slide ${i + 2} (${s.type})`, `Headline: ${s.headline.text}${tags(s.headline.facts)}`];
    if (s.body) out.push(`Body: ${s.body.text}${tags(s.body.facts)}`);
    if (s.quote) out.push(`Quote (${s.quote.id}, ${s.quote.speaker}): "${s.quote.text}"`);
    for (const n of s.numbers) out.push(`Number (${n.id}): ${n.value}, ${n.counts}`);
    lines.push(out.join('\n'));
  });
  return `SLIDES (final, in order)\n\n${lines.join('\n\n')}`;
}

/** The user message: the final slides, then the BRIEF (as the Writer gets it). */
export function captionerUserMessage(filled: FilledDraft, brief: Brief): string {
  return [slidesBlock(filled), writerUserMessage(brief)].join('\n\n');
}
