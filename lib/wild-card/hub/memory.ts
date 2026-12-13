/**
 * An in-memory HubDb for tests and offline runs: the wild_card tables' rules as the hub's jobs see
 * them (stock = inStock, newest first; ideas by rank then newest), no database.
 */
import { randomUUID } from 'node:crypto';

import type { ArchivedCard } from '@/lib/wild-card/ideator/types';
import { emptyStore, type TrendStore } from '@/lib/wild-card/trend/store';
import type { NewCostEvent } from '@/lib/wild-card/db/costs';
import { inStock, type ReviewAction, type WildCardIdeaRow, type WildCardPostRow, type WildCardRunRow, type WildCardSeedRow } from '@/lib/wild-card/db/types';

import type { HubDb, IdeaMoves } from './deps';

export interface MemoryHub extends HubDb {
  posts: WildCardPostRow[];
  ideas: WildCardIdeaRow[];
  seeds: WildCardSeedRow[];
  runs: WildCardRunRow[];
  costs: NewCostEvent[];
  reviewLog: { postId: string; action: ReviewAction; reason: string | null; by: string | null }[];
  store: TrendStore;
  archive: ArchivedCard[];
  spine: { nativeRef: string; ideaRef: string | null; id: string }[];
  /** The hub's idea moves the night reads (archived ids, pinned ids in pin order). */
  moves: IdeaMoves;
  /** Each fillSlots call's instant. */
  fills: Date[];
}

const clone = <T>(v: T): T => structuredClone(v);

export function memoryHub(init: { posts?: WildCardPostRow[]; ideas?: WildCardIdeaRow[]; seeds?: WildCardSeedRow[]; runs?: WildCardRunRow[]; store?: TrendStore; moves?: IdeaMoves; now?: () => string } = {}): MemoryHub {
  const now = init.now ?? (() => new Date().toISOString());
  let tick = 0;
  // Strictly increasing stamps, so "newest first" is well defined inside one test.
  const stamp = () => new Date(Date.parse(now()) + tick++).toISOString();
  const m: MemoryHub = {
    posts: init.posts ?? [],
    ideas: init.ideas ?? [],
    seeds: init.seeds ?? [],
    runs: init.runs ?? [],
    costs: [],
    reviewLog: [],
    store: init.store ?? emptyStore(),
    archive: [],
    spine: [],
    moves: init.moves ?? { archived: [], pinned: [] },
    fills: [],

    async listStock(today) {
      return m.posts.filter((p) => inStock(p, today)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async archivePassedMoments(today) {
      const out: string[] = [];
      for (const p of m.posts) {
        if ((p.reviewState === 'waiting' || p.reviewState === 'approved') && p.postedAt === null && p.goodUntil !== null && p.goodUntil < today) {
          Object.assign(p, { reviewState: 'archived', archiveReason: 'moment passed', archivedAt: stamp() });
          m.reviewLog.push({ postId: p.id, action: 'archive', reason: 'moment passed', by: 'night' });
          out.push(p.id);
        }
      }
      return out;
    },
    async insertPost(row, given) {
      const id = given ?? randomUUID();
      m.posts.push({ ...clone(row), id, createdAt: stamp() });
      return id;
    },
    async getPost(id) {
      return clone(m.posts.find((p) => p.id === id) ?? null);
    },
    async updatePost(id, patch) {
      const p = m.posts.find((x) => x.id === id);
      if (p) Object.assign(p, clone(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))));
    },
    async setReviewState(id, state, reason = null, by = null) {
      const p = m.posts.find((x) => x.id === id);
      if (!p) throw new Error(`no post ${id}`);
      Object.assign(p, { reviewState: state, archiveReason: state === 'archived' ? reason : null });
      m.reviewLog.push({ postId: id, action: state === 'approved' ? 'approve' : state === 'archived' ? 'archive' : 'unarchive', reason, by });
    },
    async logReview(postId, action, reason = null, by = null) {
      m.reviewLog.push({ postId, action, reason, by });
    },

    async listIdeas(o) {
      return clone(
        m.ideas
          .filter((i) => !o.states || o.states.includes(i.state))
          .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || b.createdAt.localeCompare(a.createdAt)),
      );
    },
    async insertIdeas(rows) {
      return rows.map((r) => {
        const id = randomUUID();
        const at = stamp();
        m.ideas.push({ ...clone(r), id, rankWhy: r.rankWhy ?? '', postId: r.postId ?? null, createdAt: at, updatedAt: at });
        return id;
      });
    },
    async getIdea(id) {
      return clone(m.ideas.find((i) => i.id === id) ?? null);
    },
    async updateIdea(id, patch) {
      const i = m.ideas.find((x) => x.id === id);
      if (i) Object.assign(i, clone(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))), { updatedAt: stamp() });
    },
    async applyRanking(ranks) {
      for (const r of ranks) {
        const i = m.ideas.find((x) => x.id === r.id);
        if (i) Object.assign(i, { rank: r.rank, rankWhy: r.rankWhy, state: r.state, updatedAt: stamp() });
      }
    },
    async ideaMoves() {
      return clone(m.moves);
    },
    async moveIdeaState(id, from, to) {
      const i = m.ideas.find((x) => x.id === id);
      if (!i || !from.includes(i.state)) return false;
      i.state = to;
      return true;
    },

    async getSeed(id) {
      return clone(m.seeds.find((s) => s.id === id) ?? null);
    },
    async updateSeed(id, patch) {
      const s = m.seeds.find((x) => x.id === id);
      if (s) Object.assign(s, clone(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))));
    },

    async getRun(id) {
      return clone(m.runs.find((r) => r.id === id) ?? null);
    },
    async listRuns(o) {
      return clone(m.runs.filter((r) => (!o.kinds || o.kinds.includes(r.kind)) && (!o.states || o.states.includes(r.state)) && (!o.ref || r.ref === o.ref)));
    },
    async updateRun(id, patch) {
      const r = m.runs.find((x) => x.id === id);
      if (r) Object.assign(r, clone(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))));
    },
    async recordCosts(events) {
      m.costs.push(...events.filter((e) => Number.isFinite(e.usd) && e.usd > 0));
    },

    async loadTrendStore() {
      return clone(m.store);
    },
    async saveTrendStore(s) {
      m.store = clone(s);
    },
    async readCardArchive() {
      return clone(m.archive);
    },
    async appendCardArchive(cards) {
      m.archive.push(...clone(cards));
    },

    async ensureContentItem(item) {
      const hit = m.spine.find((s) => s.nativeRef === item.nativeRef);
      if (hit) return hit.id;
      const id = randomUUID();
      m.spine.push({ ...item, id });
      return id;
    },
    async fillSlots(at) {
      m.fills.push(at);
      return 0;
    },
  };
  return m;
}
