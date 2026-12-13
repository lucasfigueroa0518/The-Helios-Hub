// Capability note: X post cards. The Wild Card judge and post generator read it at run time
// (lib/capabilities). Keep it true: when a change here alters what this tool can make, how
// well, its limits, how far it adapts or where it runs, update this note in the same change
// and set `updated`.
import type { CapabilityNote } from '@/lib/capabilities/types';

const note: CapabilityNote = {
  id: 'x-post-cards',
  name: 'X post cards',
  paths: ['lib/wild-card/generator/x-cards.ts'],
  makes:
    "A PNG of one public post on X drawn as an X post card, 1100 px wide with its height fitted to the post, rounded corners on a transparent ground: the author's real profile picture, display name, the verified check when X shows one, @handle, the post's exact words with their line breaks and emoji, its first photo, and the date line. Light by default, or dark.",
  strongAt:
    "Exact quoting: the words, name, handle and date come only from X's own public embed services and are never retyped; links, hashtags and mentions show in X's blue, as on X. Works where a page screenshot of X is refused. Reads at phone size when placed most of a frame wide.",
  weakAt:
    "Only posts on X, and only public ones: a deleted, protected or age-restricted post gives nothing, and the row's fallback is drawn. It draws the one post: not the post a reply answers, a quoted post, a poll or a link preview, and no like, repost or view counts. Only the first photo shows; a video or GIF is left out, and so is media X marks sensitive. With no profile picture from X, the avatar is a plain circle with the name's initial. Type and emoji are the machine's fonts, not X's own. The time on the date line is New York time. A long post makes a tall card.",
  adaptable:
    'Any post that shows, quotes or answers a post on X. How: the post\'s x.com or twitter.com status link, plus the word dark for a dark card. The card is a finished picture: the composer sizes, places and frames it, but cannot restyle it or show only part of the post.',
  runs: "Local and free: X's public oEmbed service and its official embed page, read in headless Chromium, then the card drawn in HTML and rendered at 2x. A few seconds per card; no AI model calls.",
  reuse: 'Wild Card posts call it through makeAssets; xPostCard is a plain function any pipeline can call with a browser (stubXCardDeps for tests).',
  updated: '2026-12-07',
};

export default note;
