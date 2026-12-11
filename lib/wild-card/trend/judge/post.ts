/**
 * What a judge (and the interpret writer) reads about one post besides its images: the fact sheet
 * in plain words, the caption, and the top comments. One renderer, so Jev and Haiku see the same
 * text.
 */
import type { FactSheet, Post, PostImages } from '../types';

/** One of the post's top ~20 comments. */
export interface TopComment {
  text: string;
  likes: number | null;
}

/** Everything one judge call needs for one post. */
export interface JudgeInput {
  post: Post;
  facts: FactSheet;
  images: PostImages;
  comments: TopComment[];
}

export const MAX_COMMENTS = 20;
const MAX_CAPTION_CHARS = 2200;
const MAX_COMMENT_CHARS = 300;

const n = (v: number) => Math.round(v).toLocaleString('en-US');

function oneDecimal(v: number): string {
  return (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '');
}

export function formatLine(facts: Pick<FactSheet, 'format' | 'slideCount' | 'durationS'>): string {
  if (facts.format === 'carousel') return `Carousel, ${facts.slideCount} slides`;
  if (facts.format === 'reel') return facts.durationS ? `Reel, ${oneDecimal(facts.durationS)} s` : 'Reel';
  return 'Photo';
}

function ageLine(days: number): string {
  if (days < 1) return 'Posted less than a day ago.';
  const d = Math.floor(days);
  return `Posted ${d} day${d === 1 ? '' : 's'} ago.`;
}

/** The fact sheet as plain lines (usability-judge.md layer 1). */
export function renderFactSheet(facts: FactSheet): string {
  const account = facts.accountKind === 'business' ? 'brand account' : facts.accountKind ? `${facts.accountKind} account` : 'account type unknown';
  const followers = facts.followers === null ? 'followers unknown' : `${n(facts.followers)} followers`;
  const lines = [
    `Page: @${facts.username} (${account}, ${followers}).`,
    `Format: ${formatLine(facts)}.`,
    ageLine(facts.ageDays),
  ];
  if (facts.usualEngagement !== null) {
    lines.push(`The page's usual engagement (likes + 3 × comments): ${n(facts.usualEngagement)}.`);
  }
  if (facts.timesUsual !== null) lines.push(`This post's engagement: ${oneDecimal(facts.timesUsual)} × the page's usual.`);
  lines.push(`Performance score (how far it beats its page's usual, about 0–100): ${oneDecimal(facts.score)}.`);
  if (facts.isCollab !== null) lines.push(`Collab post: ${facts.isCollab ? 'yes' : 'no'}.`);
  if (facts.format === 'reel' && facts.audio) {
    lines.push(`Audio: ${facts.audio === 'original' ? 'original audio' : 'a licensed song'}.`);
  }
  return lines.join('\n');
}

function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function renderComments(comments: TopComment[]): string {
  const top = comments.filter((c) => c.text.trim()).slice(0, MAX_COMMENTS);
  if (!top.length) return 'Top comments: none available.';
  return [
    'Top comments (supporting evidence only):',
    ...top.map((c) => `- ${clip(c.text.replace(/\s+/g, ' '), MAX_COMMENT_CHARS)}${c.likes ? ` (${n(c.likes)} likes)` : ''}`),
  ].join('\n');
}

/** The per-post text both judges read after the images. */
export function renderPostText(input: Pick<JudgeInput, 'facts' | 'post' | 'comments'>, imageCount: number): string {
  const what =
    input.facts.format === 'reel'
      ? `The ${imageCount} image${imageCount === 1 ? ' is a frame' : 's are frames'} from the reel, in order.`
      : input.facts.format === 'carousel'
        ? `The ${imageCount} image${imageCount === 1 ? ' is' : 's are'} the carousel's slides, in order.`
        : 'The image is the photo.';
  const caption = input.post.caption.trim() ? clip(input.post.caption, MAX_CAPTION_CHARS) : '(no caption)';
  return ['# The post', '', what, '', '## Fact sheet', renderFactSheet(input.facts), '', '## Caption', caption, '', '## ' + renderComments(input.comments)].join('\n');
}
