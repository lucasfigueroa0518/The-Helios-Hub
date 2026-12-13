/**
 * Pools (browse, swap_item): the limit clamp and the topic/url pick every kit copied (inventory §5):
 * a link matches exactly or as one of the item's links; a topic matches by shared words longer than two letters;
 * neither picks the first (the pool's best).
 */

export const DEFAULT_LIMIT = 12;
export const MAX_LIMIT = 50;

export const clampLimit = (n: number | undefined, def = DEFAULT_LIMIT, max = MAX_LIMIT): number => {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : def;
  return Math.max(1, Math.min(max, v));
};

/** Lower-case words longer than two letters. */
export function wordsOf(s: string): Set<string> {
  return new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2));
}

/** A link without its scheme, `www.`, trailing slash or fragment, for comparing. */
export function normUrl(u: string): string {
  return u.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/#.*$/, '').replace(/\/+$/, '');
}

const TEXT_KEYS = ['title', 'headline', 'name', 'question', 'text', 'caption', 'summary'] as const;
const URL_KEYS = ['url', 'link', 'source_url', 'sourceUrl', 'permalink'] as const;

/** An item's words: its title-like fields. */
export function itemText(item: unknown): string {
  if (typeof item === 'string') return item;
  if (!item || typeof item !== 'object') return '';
  const o = item as Record<string, unknown>;
  return TEXT_KEYS.map((k) => o[k]).filter((v): v is string => typeof v === 'string').join(' ');
}

/** An item's links: its url-like fields and any `links` list. */
export function itemUrls(item: unknown): string[] {
  if (!item || typeof item !== 'object') return [];
  const o = item as Record<string, unknown>;
  const out = URL_KEYS.map((k) => o[k]).filter((v): v is string => typeof v === 'string' && !!v);
  if (Array.isArray(o.links)) out.push(...o.links.filter((v): v is string => typeof v === 'string'));
  return out;
}

export type Pick<T> = { item: T; by: 'url' | 'topic' | 'first' } | { none: string };

/**
 * The pool item for a topic or a link (see the file header). `unit` names an entry in the refusals ("story");
 * `links: false` keeps "ask for a link" out of them (a type that can't take a link); `match: 'all'` needs every word
 * of the topic in the item's words (the first such item in pool order) instead of the best overlap; `match: 'most'`
 * takes the item containing the most of the topic's words, as long as it holds at least half of them (ties: pool
 * order), so a natural topic ("OpenAI funding news") still finds its story when one word is not in the headline.
 */
export function pickItem<T>(
  items: readonly T[],
  want: { topic?: string; url?: string },
  opts: { text?: (t: T) => string; urls?: (t: T) => string[]; unit?: string; links?: boolean; match?: 'best' | 'all' | 'most' } = {},
): Pick<T> {
  const unit = opts.unit ?? 'item';
  const text = opts.text ?? itemText;
  const urls = opts.urls ?? itemUrls;
  const ask = opts.links === false ? '' : ' Ask the person for a link.';
  if (!items.length) return { none: `There is no waiting ${unit} to swap in.${ask}` };
  const url = want.url?.trim();
  if (url) {
    const key = normUrl(url);
    const hit = items.find((it) => urls(it).some((u) => normUrl(u) === key));
    return hit !== undefined ? { item: hit, by: 'url' } : { none: `No waiting ${unit} has the link ${url}.` };
  }
  const topic = want.topic?.trim();
  if (topic) {
    const w = wordsOf(topic);
    let best: T | undefined;
    if (opts.match === 'all') {
      best = items.find((it) => {
        const own = text(it).toLowerCase();
        return [...w].every((x) => own.includes(x));
      });
    } else if (opts.match === 'most') {
      const need = Math.max(1, Math.ceil(w.size / 2));
      let score = 0;
      for (const it of items) {
        const own = text(it).toLowerCase();
        let n = 0;
        for (const x of w) if (own.includes(x)) n += 1;
        if (n >= need && n > score) {
          score = n;
          best = it;
        }
      }
    } else {
      let score = 0;
      for (const it of items) {
        const own = wordsOf(text(it));
        let n = 0;
        for (const x of w) if (own.has(x)) n += 1;
        if (n > score) {
          score = n;
          best = it;
        }
      }
    }
    return best !== undefined ? { item: best, by: 'topic' } : { none: `No waiting ${unit} matches "${topic}".${ask}` };
  }
  return { item: items[0]!, by: 'first' };
}

/** A query filter: items whose words contain the lower-case query (no query: all). */
export const matchesQuery = (item: unknown, query: string | undefined): boolean => {
  const q = query?.trim().toLowerCase();
  if (!q) return true;
  return `${itemText(item)} ${itemUrls(item).join(' ')}`.toLowerCase().includes(q);
};
