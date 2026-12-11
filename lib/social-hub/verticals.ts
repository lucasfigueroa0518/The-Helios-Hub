import type { Format, Vertical } from '@/lib/social-hub/types';

export type VerticalInfo = {
  id: Vertical;
  label: string;
  short: string;
  format: Format;
  /** CSS custom property holding the vertical's calendar color (SH-12). */
  colorVar: string;
  /** The vertical's own workshop page (SH-25). */
  href: string;
  /** Where its review / approval lives when the hub doesn't approve it. */
  reviewHref: string;
};

export const VERTICALS: readonly VerticalInfo[] = [
  { id: 'reels', label: 'Text on Screen', short: 'Text', format: 'reel', colorVar: '--sh-v-reels', href: '/reels', reviewHref: '/reels' },
  { id: 'explainers', label: 'Explainer Reels', short: 'Explainer', format: 'reel', colorVar: '--sh-v-explainers', href: '/explainers', reviewHref: '/explainers/reels' },
  { id: 'carousels', label: 'Carousels', short: 'Carousel', format: 'feed', colorVar: '--sh-v-carousels', href: '/carousels', reviewHref: '/social' },
  // Stories Split (SS-1): "IG Stories" became three Stories-format types on one engine (lib/social-hub/story-types.ts).
  { id: 'stories', label: 'Morning Download', short: 'Morning', format: 'story', colorVar: '--sh-v-stories', href: '/morning-download', reviewHref: '/morning-download' },
  { id: 'ai_trivia', label: 'Are you smarter than AI?', short: 'Trivia', format: 'story', colorVar: '--sh-v-ai_trivia', href: '/ai-trivia', reviewHref: '/ai-trivia' },
  { id: 'real_or_ai', label: 'Real or AI?', short: 'Real/AI', format: 'story', colorVar: '--sh-v-real_or_ai', href: '/real-or-ai', reviewHref: '/real-or-ai' },
  { id: 'last_few_days', label: 'Last Few Days', short: 'LFD', format: 'feed', colorVar: '--sh-v-last_few_days', href: '/last-few-days', reviewHref: '/last-few-days' },
  { id: 'ai_events', label: 'AI Events This Week', short: 'AI Events', format: 'feed', colorVar: '--sh-v-ai_events', href: '/ai-events', reviewHref: '/ai-events' },
  { id: 'field_notes', label: 'Field Notes', short: 'Field Notes', format: 'feed', colorVar: '--sh-v-field_notes', href: '/field-notes', reviewHref: '/field-notes' },
  { id: 'reel_ai_drama', label: 'AI Drama Reels', short: 'AI Drama', format: 'reel', colorVar: '--sh-v-reel_ai_drama', href: '/reel-ai-drama', reviewHref: '/reel-ai-drama' },
  { id: 'wild_card', label: 'Wild Card', short: 'Wild Card', format: 'feed', colorVar: '--sh-v-wild_card', href: '/wild-card', reviewHref: '/wild-card' },
];

export const VERTICAL_IDS: readonly Vertical[] = VERTICALS.map((v) => v.id);

export const FORMAT_LABEL: Record<Format, string> = {
  reel: 'Reel',
  feed: 'Feed post',
  story: 'Story',
};

export const FORMAT_PLURAL: Record<Format, string> = {
  reel: 'Reels',
  feed: 'Feed posts',
  story: 'Story sets',
};

export function verticalInfo(id: Vertical): VerticalInfo {
  const found = VERTICALS.find((v) => v.id === id);
  if (!found) throw new Error(`unknown vertical: ${id}`);
  return found;
}

export function isVertical(value: unknown): value is Vertical {
  return typeof value === 'string' && (VERTICAL_IDS as readonly string[]).includes(value);
}

/** The content types that have a page of their own (their idea pool, posts and settings): all of them. */
export const TYPE_PAGE_IDS: readonly Vertical[] = ['reels', 'explainers', 'carousels', 'stories', 'ai_trivia', 'real_or_ai', 'last_few_days', 'ai_events', 'field_notes', 'reel_ai_drama', 'wild_card'];

/** A content type's own page (its `href`): /reels, /carousels, /morning-download, /ai-trivia, /real-or-ai, /explainers, /last-few-days, /ai-events, /field-notes, /reel-ai-drama and /wild-card. */
export function typeHref(vertical: Vertical, base = '/social'): string {
  // The fixture preview has its own mirror of the hub-hosted pages. Text on Screen is a separate app page (login), so in
  // the preview it goes to its preview analytics instead: preview links never leave the preview.
  if (base === '/social/preview') return vertical === 'reels' ? `${base}/analytics/reels` : `${base}/type/${vertical}`;
  return verticalInfo(vertical).href;
}
