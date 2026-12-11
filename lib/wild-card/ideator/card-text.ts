/**
 * How a pool card reads to the ideator: one short index line for the nightly pool list, and the
 * whole card for open_card and the brief writer. Labels here are the ones prompts.ts names
 * ("Borrow, how", ★).
 */
import type { PoolCard } from './types';

const TRICK_CHARS = 160;
const WORKED_CHARS = 120;
const NOTE_CHARS = 100;
const CAPTION_CHARS = 600;

/** Trim to a word boundary under `max` characters, with an ellipsis when cut. */
export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '')}…`;
}

/** About 40 tokens: id, format, the trick worth borrowing ("Borrow, how"), why it worked. ★ marks a thumbs-up. */
export function indexLine(c: PoolCard): string {
  const parts = [
    `${c.thumb === 'up' ? '★ ' : ''}${c.postId}`,
    c.card.format,
    `trick: ${clip(c.card.borrowHow, TRICK_CHARS)}`,
    `worked: ${clip(c.card.whyItWorked[0] ?? '', WORKED_CHARS)}`,
  ];
  if (c.note) parts.push(`Lucas: ${clip(c.note, NOTE_CHARS)}`);
  return parts.join(' · ');
}

/** The whole card. `caption` adds the post's caption (open_card); the brief writer reads it without. */
export function cardText(c: PoolCard, opts: { caption?: boolean } = {}): string {
  const post = c.input.post;
  const lines = [
    `Card ${c.postId} · @${post.username} · ${c.card.format} · posted ${post.takenAt.slice(0, 10)} · ${post.permalink}`,
    `Hook (${c.card.hook.type}): ${c.card.hook.words}`,
    `Skeleton: ${c.card.skeleton}`,
    `Look: ${c.card.look}`,
    `Tone: ${c.card.tone}`,
    'Why it worked:',
    ...c.card.whyItWorked.map((w) => `- ${w}`),
    `Borrow, what: ${c.card.borrowWhat}`,
    `Borrow, how: ${c.card.borrowHow}`,
    `Audience fit: ${c.card.audienceFit}`,
  ];
  if (c.note) lines.push(`Lucas's note: ${c.note}`);
  if (opts.caption && post.caption.trim()) lines.push(`Caption: ${clip(post.caption, CAPTION_CHARS)}`);
  return lines.join('\n');
}
