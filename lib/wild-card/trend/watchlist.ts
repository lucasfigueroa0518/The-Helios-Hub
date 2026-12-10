/**
 * The watchlist: the love + like pages Lucas kept from page-pick batches 1 and 2, minus the
 * "not for us" lists and minus @nasa (removed 2026-12-04). 54 pages, 5 of them love pages.
 * Source: planning/Wild Card/watchlist-picks.md.
 *
 * Also the search lists for the ScrapeCreators lanes (planning/Wild Card/IDEA.md rows 16 and 24).
 * Meta hashtag search needs app review, so the 20 niche hashtags run through ScrapeCreators'
 * hashtag search too, in the same 'sc-hashtag' source (post-sources-research.md, access check).
 */
import type { WatchPage } from './types';

const LOVE = ['kurzgesagt', 'duolingo', 'dudewithsign', '9gag', 'mytherapistsays'];

const LIKE = [
  // Batch 1
  'evolving.ai', 'therundownai', 'ai.theshift', 'uncover.ai', 'theaifield', 'chatgptricks',
  'researchingai', 'tiffintech', 'cleoabram', 'verge', 'ijustine', 'interestingengineering',
  'tech.explain1', 'morningbrew', 'aliabdaal', 'hankgreen', 'theonion', 'kallaway', 'hormozi',
  'garyvee', 'visualizevalue', 'thefuturishere', 'canva',
  // Batch 2
  'xkcd', 'sarcasm_only', 'studysays', 'pubity', 'daquan', 'memezar', 'introverts.thoughts',
  'gamingbible', 'discord', 'lego', '3blue1brown', 'smartereveryday', 'crashcourse',
  'neildegrassetyson', 'astronomypicturesdaily', 'explainedlearn', 'getintoai', 'learnaifaster',
  'chatgptips', 'ai.news.daily', 'mattfarmerai', 'aigleeson', 'nicola.ai', 'protips.ai',
  'gregisenberg', 'jameygannon',
];

export const WATCHLIST: readonly WatchPage[] = [
  ...LOVE.map((username) => ({ username, love: true })),
  ...LIKE.map((username) => ({ username, love: false })),
];

export const LOVE_PAGES: ReadonlySet<string> = new Set(LOVE);

/** ScrapeCreators broad hashtags, outside the niche (IDEA row 24). */
export const BROAD_HASHTAGS: readonly string[] = [
  'memes', 'relatable', 'funny', 'didyouknow', 'facts', 'lifehacks', 'explained', 'infographic',
  'nerdhumor', 'studymotivation',
];

/** The 20 fixed niche hashtags (IDEA row 24); through ScrapeCreators until Meta's app review. */
export const NICHE_HASHTAGS: readonly string[] = [
  'ai', 'artificialintelligence', 'chatgpt', 'aitools', 'generativeai', 'openai', 'claudeai',
  'aiart', 'tech', 'technews', 'futuretech', 'coding', 'techhumor', 'science', 'sciencefacts',
  'studytips', 'learnsomethingnew', 'productivity', 'startup', 'sidehustle',
];

/** ScrapeCreators reels keyword searches (IDEA row 24). */
export const AI_KEYWORDS: readonly string[] = ['AI tool', 'ChatGPT tips', 'AI news', 'AI meme'];

/** Lane name for a hashtag ('#memes'); keywords keep their text; trending is 'trending'. */
export function hashtagLane(tag: string): string {
  return `#${tag.replace(/^#/, '').toLowerCase()}`;
}
