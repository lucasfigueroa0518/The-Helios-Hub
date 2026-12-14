/**
 * Live: the scene-module designer both video kits use for edit_html with a brief, and Explainers' `design` (one
 * Messages call that writes a scene's whole module). Every import is lazy, so importing this file loads no client.
 * No prompt caching here (revisions calls run uncached: Tommy, 2026-12-13).
 */
import type { HtmlDesignInput } from '../../toolbox';
import { SCENE_MODULE_CONTRACT } from './html-store';

/** The most one module may take (a scene module is a few hundred lines of SVG-drawing code). */
const MAX_TOKENS = 16_000;

/** The request: the type's design system and the module contract, then the current module (unless fresh) and the brief. */
export function moduleDesignRequest(model: string, input: HtmlDesignInput) {
  const system = `${input.designSystem}\n\n${SCENE_MODULE_CONTRACT}`;
  const parts = [input.current ? `THE SCENE MODULE AS IT IS NOW\n${input.current}` : 'There is no module to start from: write the scene from the brief.', `WHAT TO CHANGE\n${input.brief.trim()}`];
  return { model, max_tokens: MAX_TOKENS, system: [{ type: 'text' as const, text: system }], messages: [{ role: 'user' as const, content: parts.join('\n\n') }] };
}

/** The module's code from a reply: its text, any code fence taken off. */
export const moduleFromReply = (content: { type: string; text?: string }[]) =>
  content
    .filter((b) => b.type === 'text')
    .map((b) => b.text ?? '')
    .join('\n')
    .replace(/^\s*```\w*\n?|\n?```\s*$/g, '')
    .trim();

/** One call: the new module ('' when none came back: the caller says so) and what it cost. */
export async function designSceneModule(model: string, input: HtmlDesignInput): Promise<{ code: string; usd: number }> {
  const [{ newAnthropic }, { priceAnthropicUsage, usageBucketsFromMessage }] = await Promise.all([import('@/lib/anthropic-client'), import('@/lib/anthropic-pricing')]);
  const message = await newAnthropic().messages.create(moduleDesignRequest(model, input) as never);
  const m = message as unknown as { model: string; content: { type: string; text?: string }[] };
  const usd = Number(priceAnthropicUsage(usageBucketsFromMessage(message as never), { modelId: m.model }).costUsd);
  return { code: moduleFromReply(m.content), usd };
}
