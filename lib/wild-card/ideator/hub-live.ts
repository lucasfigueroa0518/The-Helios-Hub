/**
 * The ideator's live hub providers: read-only, through the hub's existing read helpers where one
 * exists. Every statement here is a SELECT; nothing writes. Only the runner uses this file (tests use
 * stub.ts stand-ins and read this file's text for the no-writes check).
 *
 * - news: lib/intake/read.ts listStories (scored stories of the last 14 days)
 * - field_notes: lib/field-notes/store.ts listSelectableTips
 * - drama: reel_ai_drama.story_bank, unused stories (the explainers' handle, like the hub's own reads)
 * - trivia: lib/stories/pool.ts openPool, series ai_trivia
 * - events: lib/networking/repository.ts listKeptEvents, scheduled, upcoming
 * - pillarTitles: the hub's own loader (readAll + buildDataset), filtered to the window
 */
import { listSelectableTips } from '@/lib/field-notes/store';
import { bigOutletsOf } from '@/lib/intake/outlets';
import { listStories } from '@/lib/intake/read';
import type { IntakeQuery, ScoredStory } from '@/lib/intake/types';
import { listKeptEvents } from '@/lib/networking/repository';
import { METROS } from '@/lib/networking/types';
import { explainersHubQuery, liveHubQuery, type HubQuery } from '@/lib/social-hub/db';
import { buildDataset } from '@/lib/social-hub/dataset';
import { readDeleted, withoutDeleted } from '@/lib/social-hub/deleted';
import { readAll } from '@/lib/social-hub/load';
import { readRejected, withRejections } from '@/lib/social-hub/rejected';
import { VERTICALS } from '@/lib/social-hub/verticals';
import { openPool } from '@/lib/stories/pool';

import { clip } from './card-text';
import type { HubRow, HubSource, IdeatorSources, PillarState, PillarTitle } from './types';

const DAY_MS = 86_400_000;
const NEWS_DAYS = 14;
/** Most recently active stories read for the news lookup; ranked and filtered in code. */
const NEWS_READ_LIMIT = 300;
const DRAMA_READ_LIMIT = 400;
const EVENTS_AHEAD_DAYS = 60;
const DETAIL_CHARS = 180;

/** A lookup row plus the text its query words are matched against. */
type Row = HubRow & { haystack: string };

const iso = (d: Date | string | null | undefined): string | null => (d == null ? null : new Date(d).toISOString());

/** Every word of the query must appear in the row's text. */
export function matchesQuery(haystack: string, query: string | null): boolean {
  const words = (query ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  const text = haystack.toLowerCase();
  return words.every((w) => text.includes(w));
}

/** Pillar titles that a read did get, when some content types failed to read. */
export class PillarReadError extends Error {
  constructor(
    message: string,
    readonly partial: PillarTitle[],
  ) {
    super(message);
    this.name = 'PillarReadError';
  }
}

function newsImportance(s: ScoredStory): number[] {
  return [s.scores['major-news'] ?? -1, bigOutletsOf(s.members).length, s.members.length, s.lastJoinedAt.getTime()];
}

function byImportance(a: ScoredStory, b: ScoredStory): number {
  const x = newsImportance(a);
  const y = newsImportance(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i]! - x[i]!;
  return a.id.localeCompare(b.id);
}

export function liveIdeatorSources(a: { q?: HubQuery; explainersQ?: Promise<HubQuery> } = {}): IdeatorSources {
  const q = a.q ?? liveHubQuery;
  const intake: IntakeQuery = { query: (text, params) => q(text, params) };
  let explainers: Promise<HubQuery> | null = a.explainersQ ?? null;
  const explainersHandle = (): Promise<HubQuery> => {
    explainers ??= q === liveHubQuery ? explainersHubQuery() : Promise.resolve(q);
    return explainers.catch((err: unknown) => {
      explainers = null;
      throw new Error(`the AI Drama story bank lives on the explainers database, which this machine can't reach (set EXPLAINERS_DATABASE_URL or EXPLAINERS_DB=supabase): ${err instanceof Error ? err.message : String(err)}`);
    });
  };

  const readers: Record<HubSource, () => Promise<Row[]>> = {
    async news() {
      const stories = await listStories(intake, { since: new Date(Date.now() - NEWS_DAYS * DAY_MS), families: ['feeds', 'search', 'reels', 'seed'], limit: NEWS_READ_LIMIT });
      return stories
        .filter((s) => Object.keys(s.scores).length > 0)
        .sort(byImportance)
        .map((s) => {
          const primary = s.members.find((m) => m.role === 'primary') ?? s.members[0];
          const outlets = bigOutletsOf(s.members);
          const where = outlets.length ? outlets.slice(0, 3).join(', ') : primary?.sourceName ?? '';
          const body = primary?.body ?? '';
          return {
            title: s.headline,
            detail: clip([where, body].filter(Boolean).join(': '), DETAIL_CHARS),
            date: iso(s.eventDate ?? s.firstSeenAt),
            url: primary?.url ?? s.representativeKey,
            haystack: [s.headline, ...s.members.map((m) => `${m.headline} ${m.body.slice(0, 2000)}`)].join(' '),
          };
        });
    },
    async field_notes() {
      const tips = await listSelectableTips(q);
      return tips
        .sort((x, y) => (y.score ?? -1) - (x.score ?? -1) || y.createdAt.localeCompare(x.createdAt))
        .map((t) => ({
          title: t.subject,
          detail: clip(t.useWithResult, DETAIL_CHARS),
          date: t.publishedAt ?? t.createdAt,
          url: t.sourceUrl,
          haystack: `${t.subject} ${t.useWithResult} ${t.sourceLabel ?? ''}`,
        }));
    },
    async drama() {
      const eq = await explainersHandle();
      const { rows } = await eq<{ title: string; line: string; event_date: string | null; created_at: Date | string }>(
        `SELECT title, line, event_date, created_at FROM reel_ai_drama.story_bank
          WHERE status = 'unused' ORDER BY strength DESC, created_at DESC LIMIT $1`,
        [DRAMA_READ_LIMIT],
      );
      return rows.map((r) => ({ title: r.title, detail: clip(r.line, DETAIL_CHARS), date: r.event_date ?? iso(r.created_at), url: null, haystack: `${r.title} ${r.line}` }));
    },
    async trivia() {
      const pool = await openPool({ query: (text, params) => q(text, params) }, 'ai_trivia');
      return (pool.trivia ?? []).map((t) => {
        const answer = t.q.options.find((o) => o.letter === t.q.correct)?.text ?? t.q.correct;
        return {
          title: t.q.question,
          detail: clip(`Answer: ${answer}. ${t.q.answerLine}`, DETAIL_CHARS),
          date: t.writtenOn,
          url: t.q.sources[0] ?? null,
          haystack: `${t.q.question} ${t.q.options.map((o) => o.text).join(' ')} ${t.q.answerLine}`,
        };
      });
    },
    async events() {
      const now = new Date();
      const events = await listKeptEvents({ metros: METROS, bucket: 'tech', from: now, to: new Date(now.getTime() + EVENTS_AHEAD_DAYS * DAY_MS) }, q);
      return events
        .filter((e) => e.attendance === 'in_person' || e.attendance === 'hybrid')
        .map((e) => ({
          title: e.title,
          detail: clip([[e.metro, e.venueName, e.hostName].filter(Boolean).join(' · '), e.description].filter(Boolean).join(': '), DETAIL_CHARS),
          date: e.startAt,
          url: e.canonicalUrl || null,
          haystack: `${e.title} ${e.description} ${e.hostName ?? ''} ${e.metro}`,
        }));
    },
  };

  // One read per source per night; a failed read is retried on the next lookup.
  const cache = new Map<HubSource, Promise<Row[]>>();
  const rowsOf = (source: HubSource): Promise<Row[]> => {
    let p = cache.get(source);
    if (!p) {
      p = readers[source]();
      cache.set(source, p);
      p.catch(() => cache.delete(source));
    }
    return p;
  };

  return {
    async hubLookup(source, query, limit) {
      const rows = await rowsOf(source);
      return rows.filter((r) => matchesQuery(r.haystack, query)).slice(0, limit).map(({ haystack: _h, ...row }) => row);
    },

    async pillarTitles(now, days) {
      const since = now.getTime() - days * DAY_MS;
      const [reads, deleted, rejected] = await Promise.all([readAll(q, a.explainersQ, now), readDeleted(q).catch(() => []), readRejected(q).catch(() => [])]);
      const dataset = withRejections(withoutDeleted(buildDataset(reads, null, now), deleted), rejected);
      const label = new Map(VERTICALS.map((v) => [v.id, v.label]));
      const rank: Record<PillarState, number> = { posted: 0, scheduled: 1, pooled: 2 };
      const out: (PillarTitle & { order: number })[] = [];
      for (const p of dataset.posts) {
        const pillar = label.get(p.vertical) ?? p.vertical;
        const posted = p.status === 'published' && p.postedAt ? Date.parse(p.postedAt) : NaN;
        // Made and queued counts as scheduled: most finished posts wait in 'ready' for a slot. A
        // queued post counts when its planned day is in the window or ahead, or it has no day yet.
        const queued = p.status === 'scheduled' || p.status === 'publishing' || p.status === 'ready';
        const plannedAt = p.publishAt ?? (p.nyDate ? `${p.nyDate}T12:00:00Z` : null);
        const ahead = queued ? (plannedAt ? Date.parse(plannedAt) : now.getTime()) : NaN;
        if (posted >= since && posted <= now.getTime()) out.push({ pillar, title: p.name, state: 'posted', date: p.postedAt, order: -posted });
        else if (ahead >= since) out.push({ pillar, title: p.name, state: 'scheduled', date: plannedAt, order: ahead });
      }
      for (const i of dataset.ideas) {
        if (i.state !== 'idea_only' && i.state !== 'content_ready' && i.state !== 'on_deck') continue;
        out.push({ pillar: label.get(i.vertical) ?? i.vertical, title: i.title, state: 'pooled', date: i.createdAt, order: -(i.score ?? 0) });
      }
      const seen = new Set<string>();
      const titles = out
        .sort((x, y) => x.pillar.localeCompare(y.pillar) || rank[x.state] - rank[y.state] || x.order - y.order)
        .filter((t) => {
          const key = `${t.pillar}\u0000${t.title.trim().toLowerCase()}`;
          if (!t.title.trim() || seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map(({ order: _o, ...t }) => t);
      if (dataset.errors.length) {
        const which = dataset.errors.map((e) => `${label.get(e.vertical) ?? e.vertical} (${e.message})`).join('; ');
        throw new PillarReadError(`some content types could not be read: ${which}`, titles);
      }
      return titles;
    },
  };
}
