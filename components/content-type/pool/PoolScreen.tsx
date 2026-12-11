'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';

import { clearOldHold } from '@/components/content-type/AiEventsPoolButtons';
import { GenerateConfirm } from '@/components/content-type/GenerateConfirm';
import { postQueue } from '@/components/content-type/queue-post';
import { useRunProgress } from '@/components/content-type/run-progress';
import { ownRun, panelRun, runForPost, useTicking } from '@/components/content-type/pool/bits';
import { IdeaPanel } from '@/components/content-type/pool/IdeaPanel';
import { IdeaRow } from '@/components/content-type/pool/IdeaRow';
import { PostRow } from '@/components/content-type/pool/MadeRow';
import { PoolBoard } from '@/components/content-type/pool/PoolBoard';
import { BOARD_AHEAD_DAYS, BOARD_BACK_DAYS, type PoolPageData } from '@/components/content-type/pool/pool-data';
import { PoolTabs, poolTabOf, type PoolTab } from '@/components/content-type/pool/PoolTabs';
import { PostPanel } from '@/components/content-type/pool/PostPanel';
import { TYPE_CONFIG } from '@/lib/content-type/config';
import type { TypeBenchItem, TypeCard, TypeHubModel } from '@/lib/content-type/model';
import { madeRowState, seedPoolFull, type PoolRowState } from '@/lib/content-type/pool-rules';
import { wildCardNeeds, wildCardRunwayLine } from '@/lib/content-type/wild-card-needs';
import { poolBoard, poolMade, poolRowKey, poolRows, poolRunway, poolSlotsPerDay, poolWaiting, type PoolIdeaRow, type PoolPostRow, type PoolRow } from '@/lib/content-type/pool-view';
import type { DaySpend } from '@/lib/content-type/day-spend';
import { fetchDaySpend } from '@/lib/content-type/day-spend-client';
import { hasDaySpend } from '@/lib/content-type/day-spend-types';
import type { GenerateIdea } from '@/lib/content-type/queue-client';
import { refreshHubPage } from '@/lib/content-type/refresh-client';
import { POOL_CAP } from '@/lib/social-hub/queue';
import { addDays, nyDateOf, nyDayStart } from '@/lib/social-hub/time';
import type { HubIdea, HubPost } from '@/lib/social-hub/types';
import { displayName } from '@/lib/social-hub/views/format';

// The draggable queue carries dnd-kit (~14 KB gz). It is still server-rendered, so the list paints exactly as before;
// its code loads as its own chunk instead of blocking the page's first-load JS. Dragging needs a held press, by then it is in.
const PoolQueue = dynamic(() => import('@/components/content-type/PoolQueue').then((m) => m.PoolQueue));

/**
 * The pool screen (pool UI contract §5, mock docs/superpowers/specs/mocks/2026-11-15-pool-screen.html): the header
 * line and runway, the next three days, Pool | Settings, the one list with its Up next band (ideas in ring order, a made
 * one with its made mark, a made post with no idea as its own row: one pool, slotting 2026-11-29 R7), and the idea and
 * post panels.
 * Every type page draws its pool with it; the type's settings (TYPE_CONFIG[type].pool) are all that differ.
 *
 * Its writes go only through the existing routes: Pin, Unpin, Archive and the drag through the idea queue
 * (queue-post.ts, PoolQueue), Make it through the make function the page hands in. Archive takes effect on screen at
 * once and is written when its 5-second Undo runs out (the queue has no unarchive), so Undo is real.
 *
 * Styles: components/content-type/type-base.css (type pages, the preview) or app/reels/reels-page.css (/reels), imported
 * by the pages that draw it, so this file stays importable where CSS is not (the page tests).
 */

const UNDO_MS = 5000;
const LEAVE_MS = 200;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const article = (word: string) => (/^[aeiou]/i.test(word) ? 'an' : 'a');
const WHOLE_LIST = new Set(['last_few_days', 'ai_events']);
type Open = { kind: 'idea'; id: string } | { kind: 'post'; id: string } | null;
type Toast = { kind: 'archive'; id: string; title: string } | { kind: 'note'; text: string } | null;
type Ask = { id: string; title: string; reason: 'top' | 'over_cap'; costUsd: number | null } | null;

/** The bench in the order the person sees it while a drop is on its way: `seen` takes the places its rows hold. */
function applySeen(bench: readonly TypeBenchItem[], seen: readonly string[] | null): TypeBenchItem[] {
  if (!seen) return [...bench];
  const byId = new Map(bench.map((b) => [b.idea.id, b]));
  const queue = seen.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  const inSeen = new Set(queue.map((b) => b.idea.id));
  let k = 0;
  return bench.map((b) => (inSeen.has(b.idea.id) ? queue[k++] ?? b : b));
}

export function PoolScreen({ model, data, readOnly = false, make, generate, seed, postExtras, ideaExtras, progress, settings, initialTab = 'pool', fullPostBase, fromPath }: {
  model: TypeHubModel;
  /** The dataset's pieces (posts, slots, moves), each post's card, and the one `now`. Missing: the model alone, drawn now. */
  data?: PoolPageData | null;
  /** The preview: no buttons that write. */
  readOnly?: boolean;
  /** Make it on one idea (Explainers, AI Drama, Field Notes). */
  make?: GenerateIdea;
  /** Asked about when an idea with nothing made is pinned or dragged into today's slots. Defaults to `make`. */
  generate?: GenerateIdea;
  /** The type's Seed button, switched off at the cap. */
  seed?: (opts: { disabled: boolean }) => ReactNode;
  /** A type's own controls in the post panel (Text on Screen: song, finish, publish). */
  postExtras?: (post: HubPost) => ReactNode;
  /** A type's own controls in the idea panel (Text on Screen: Generate Reel). */
  ideaExtras?: (idea: HubIdea) => ReactNode;
  /** The run-progress strip, under the runway. */
  progress?: ReactNode;
  /**
   * The Settings tab (settings standard D8, D9: components/content-type/pool/SettingsTab.tsx), built by the type page
   * outside the read-only hub code because it writes. None (the preview): the Pool tab alone.
   */
  settings?: ReactNode;
  /** The tab shown first (`?tab=settings` opens Settings; an older `ideas` or `made` opens the Pool). */
  initialTab?: PoolTab | 'ideas' | 'made';
  fullPostBase: string;
  fromPath: string;
}) {
  const router = useRouter();
  const vertical = model.vertical;
  const config = TYPE_CONFIG[vertical];
  const { noun, order } = config.pool;
  const moves = readOnly ? { pin: false, drag: false, archive: false, make: false } : { ...config.pool.moves, make: config.pool.moves.make && make != null };
  const askWith = generate ?? make;
  const wholeList = WHOLE_LIST.has(vertical);
  const live = useRunProgress();

  const nowIso = data?.nowIso;
  // One `now` per read: the board and Up next must agree.
  const now = useMemo(() => {
    if (nowIso) return new Date(nowIso);
    // No read time handed in (a test render): now, if it is still the model's day, else the start of the model's day.
    const clock = new Date();
    return nyDateOf(clock) === model.today ? clock : nyDayStart(model.today);
  }, [nowIso, model]);
  const source = data?.source;
  const cards = useMemo(() => data?.cards ?? {}, [data]);

  const [tab, setTab] = useState<PoolTab>(poolTabOf(initialTab) === 'settings' && settings ? 'settings' : 'pool');
  const [startDay, setStartDay] = useState(model.today);
  const [group, setGroup] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [versionId, setVersionId] = useState<string | null>(null);
  const [seen, setSeen] = useState<string[] | null>(null);
  const [pinOverride, setPinOverride] = useState<Record<string, boolean>>({});
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [leaving, setLeaving] = useState<string | null>(null);
  const [making, setMaking] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState<string | null>(null);
  // Today's spend for the Make it card. Read only when the card opens, never on page load (perf budgets):
  // the sum over cost events is not something every visit should wait for.
  const [daySpend, setDaySpend] = useState<DaySpend | null>(null);
  const spendOpen = confirming != null && hasDaySpend(model.vertical);
  useEffect(() => {
    if (!spendOpen) return undefined;
    const controller = new AbortController();
    setDaySpend(null);
    fetchDaySpend(model.vertical, controller.signal).then(setDaySpend).catch(() => undefined);
    return () => controller.abort();
  }, [spendOpen, confirming, model.vertical]);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [flashes, setFlashes] = useState<Record<string, number>>({});
  const [pops, setPops] = useState<Record<string, boolean>>({});
  const pending = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A fresh read is the truth again: optimistic pins and Making marks give way to it.
  useEffect(() => {
    setPinOverride({});
    setMaking(new Set());
    setHidden((prev) => (pending.current && prev.has(pending.current.id) ? new Set([pending.current.id]) : prev.size ? new Set() : prev));
  }, [model]);

  const flash = useCallback((id: string, pop = false) => {
    setFlashes((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }));
    if (pop) {
      setPops((prev) => ({ ...prev, [id]: true }));
      setTimeout(() => setPops((prev) => ({ ...prev, [id]: false })), 400);
    }
  }, []);
  const note = useCallback((text: string) => {
    setToast({ kind: 'note', text });
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setToast((t) => (t?.kind === 'note' ? null : t)), 6000);
  }, []);
  const refresh = useCallback(() => void refreshHubPage(router), [router]);

  // ── The lists ──
  const adjusted = useCallback((withSeen: boolean): TypeHubModel => {
    let bench = model.bench.filter((b) => !hidden.has(b.idea.id)).map((b) => (b.idea.id in pinOverride ? { ...b, pinned: pinOverride[b.idea.id] } : b));
    const newPins = bench.filter((b) => pinOverride[b.idea.id] === true);
    if (newPins.length) bench = [...newPins, ...bench.filter((b) => pinOverride[b.idea.id] !== true)];
    return { ...model, bench: withSeen ? applySeen(bench, seen) : bench };
  }, [model, hidden, pinOverride, seen]);
  const serverRows = useMemo(() => poolRows(adjusted(false), now, source ?? undefined), [adjusted, now, source]);
  const viewModel = useMemo(() => adjusted(true), [adjusted]);
  const rows = useMemo(() => (seen ? poolRows(viewModel, now, source ?? undefined) : serverRows), [seen, viewModel, now, source, serverRows]);
  // The ideas waiting to be made: the runway, the waiting count and the Seed cap count these, not the made rows.
  const waiting = useMemo(() => rows.filter(poolWaiting) as PoolIdeaRow[], [rows]);
  const madeRows = useMemo(() => poolMade(model, now, source ?? undefined), [model, now, source]);
  const board = useMemo(() => poolBoard(viewModel, startDay, 3, { ...(source ?? {}), now }), [viewModel, startDay, source, now]);
  const slotsPerDay = useMemo(() => poolSlotsPerDay(model, source ?? undefined), [model, source]);
  const runway = poolRunway(waiting.length, slotsPerDay);
  // Wild Card: approved posts fill its slots, so its line is the stock and its Needs you rule (decision 5).
  const wildNeeds = vertical === 'wild_card' ? wildCardNeeds(madeRows.map((r) => r.post), slotsPerDay) : null;
  // Full: the real open count, not the list (which is capped at 30 for every type); see seedPoolFull for which types
  // switch Seed off at the cap (Trivia and Real or AI? never do).
  const full = seedPoolFull({
    vertical, poolOpen: model.poolOpen, hidden: hidden.size, group, groups: model.groups,
    openIn: (name) => waiting.filter((r) => r.idea.group === name).length,
  });

  const stateOf = (row: PoolIdeaRow): PoolRowState => {
    if (making.has(row.idea.id)) return 'making';
    const run = ownRun(row.idea, live);
    if (run && (run.state === 'queued' || run.state === 'running')) return 'making';
    return row.state;
  };
  // AI Events: an event pinned with the retired Pin button (ai_events.pool, `idea.hold`) is still honored by the night,
  // so it shows as pinned and Unpin clears it too.
  const oldPin = (idea: HubIdea) => vertical === 'ai_events' && idea.hold === 'pinned';
  const pinnedOf = (row: PoolIdeaRow) => pinOverride[row.idea.id] ?? (row.pinned || oldPin(row.idea));
  // A row the live feed shows as Making says "making now" in its Up next slot, like its badge.
  const liveRow = (row: PoolIdeaRow): PoolIdeaRow => {
    if (!row.slot || row.state === 'making' || stateOf(row) !== 'making' || row.slot.makes === 'making now') return row;
    const slot = { ...row.slot, makes: 'making now' };
    return { ...row, slot, meta: [`${slot.label} · ${slot.makes}`, ...row.meta.slice(1)] };
  };

  // Groups (Stories' series, AI Events' cities): a filter over the same list.
  // A made post's own row has no group (an AI Events week post holds every city), so it shows under every city.
  const inGroup = (r: PoolRow, name: string) => (r.idea ? r.idea.group === name : true);
  const groupTabs = model.groups.map((name) => ({ name, n: rows.filter((r) => r.idea?.group === name).length }));
  // A made post waiting for your approval (its own row, no idea) sits in the Needs you band at the top, out of the
  // ordered list: it fills no slot and never moves, so the pins keep the list's head (Tommy, 2026-11-30).
  const awaiting = (r: PoolRow): r is PoolPostRow => r.idea == null && r.made.state === 'needs_you';
  const inView = group ? rows.filter((r) => inGroup(r, group)) : rows;
  const review = inView.filter(awaiting);
  const shown = inView.filter((r): boolean => !awaiting(r));
  const shownServer = (group ? serverRows.filter((r) => inGroup(r, group)) : serverRows).filter((r): boolean => !awaiting(r));

  // PoolQueue's rows follow the server's order only, so a drop is not reset by its own echo. A made post's own row
  // rides in the same list, fixed: it is not an idea, so it never moves and no move names it.
  const hasContentOf = (r: PoolIdeaRow) => model.content[r.idea.id] != null || (r.made != null && !poolWaiting(r));
  const queueKey = shownServer.map((r) => (r.idea ? `${r.idea.id}${r.pinned ? '*' : ''}${hasContentOf(r) ? '+' : ''}` : poolRowKey(r))).join();
  useEffect(() => setSeen(null), [queueKey]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt only when the server's order changes
  const queueRows = useMemo(() => shownServer.map((r) => (r.idea
    ? { id: r.idea.id, pinned: r.pinned, hasContent: hasContentOf(r), title: r.idea.title }
    : { id: poolRowKey(r), pinned: false, hasContent: true, title: displayName(r.post), fixed: true })), [queueKey]);
  const onOrder = useCallback((ids: string[]) => setSeen((prev) => (prev && prev.join() === ids.join() ? prev : ids)), []);
  const rowById = new Map(rows.map((r) => [poolRowKey(r), r]));
  const upShown = shown.filter((r) => r.upNext);
  // Later starts after the last Up next row (a made row may sit among them, in ring order).
  const lastUp = shown.reduce((at, r, i) => (r.upNext ? i : at), -1);
  const laterRow = lastUp >= 0 ? shown[lastUp + 1] ?? null : null;
  const laterId = laterRow ? poolRowKey(laterRow) : null;
  const laterCount = lastUp >= 0 ? shown.length - lastUp - 1 : 0;
  const upDays = [...new Set(upShown.flatMap((r) => (r.slot ? [r.slot.label.split(' ')[0]!] : [])))];

  // ── Moves ──
  const commitArchive = useCallback((id: string) => {
    postQueue({ vertical, action: 'archive', ideaId: id })
      .then(() => refresh())
      .catch((e: unknown) => {
        setHidden((prev) => { const next = new Set(prev); next.delete(id); return next; });
        note(`Could not archive: ${e instanceof Error ? e.message : String(e)}`);
      });
  }, [vertical, refresh, note]);
  const flushPending = useCallback(() => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    commitArchive(p.id);
  }, [commitArchive]);
  useEffect(() => {
    const onHide = () => flushPending();
    window.addEventListener('pagehide', onHide);
    return () => { window.removeEventListener('pagehide', onHide); flushPending(); };
  }, [flushPending]);

  function archive(row: { idea: HubIdea }) {
    flushPending();
    const id = row.idea.id;
    setOpen(null);
    setConfirming(null);
    setLeaving(id);
    setTimeout(() => {
      setLeaving(null);
      setHidden((prev) => new Set(prev).add(id));
      setToast({ kind: 'archive', id, title: row.idea.title });
      pending.current = {
        id,
        timer: setTimeout(() => {
          pending.current = null;
          setToast((t) => (t?.kind === 'archive' && t.id === id ? null : t));
          commitArchive(id);
        }, UNDO_MS),
      };
    }, LEAVE_MS);
  }
  function undo() {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    setHidden((prev) => { const next = new Set(prev); next.delete(p.id); return next; });
    setToast(null);
    requestAnimationFrame(() => flash(p.id));
  }

  async function pin(row: PoolIdeaRow) {
    const id = row.idea.id;
    const next = !pinnedOf(row);
    setPinOverride((prev) => ({ ...prev, [id]: next }));
    if (next) flash(id, true);
    try {
      await postQueue({ vertical, action: next ? 'pin' : 'unpin', ideaId: id });
      if (!next && oldPin(row.idea)) await clearOldHold(id);
      if (next && askWith && model.content[id] == null && row.made == null && moves.make) setAsk({ id, title: row.idea.title, reason: 'top', costUsd: null });
      refresh();
    } catch (e) {
      setPinOverride((prev) => { const copy = { ...prev }; delete copy[id]; return copy; });
      note(`Could not ${next ? 'pin' : 'unpin'}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function makeIt(row: { idea: HubIdea }) {
    if (!make) return;
    const id = row.idea.id;
    setBusy(id);
    try {
      const out = await make(id, false);
      if (out.ok) {
        setConfirming(null);
        setMaking((prev) => new Set(prev).add(id));
        flash(id);
        refresh();
      } else if (out.ask === 'over_cap') {
        setConfirming(null);
        setAsk({ id, title: row.idea.title, reason: 'over_cap', costUsd: out.costUsd });
      } else {
        note(out.message);
      }
    } finally {
      setBusy(null);
    }
  }

  const costUsd = data?.costPerPostMicros != null ? data.costPerPostMicros / 1e6 : null;

  // ── Panels ──
  const ticking = open != null && live.some((item) => item.state !== 'failed');
  const tick = useTicking(ticking);
  const allCards = useMemo(() => {
    const map = new Map<string, TypeCard>();
    const add = (c: TypeCard | null | undefined) => { if (c && !map.has(c.post.id)) map.set(c.post.id, c); };
    for (const c of Object.values(cards)) add(c);
    for (const d of model.days) for (const c of d.cards) add(c);
    for (const b of model.bench) add(b.card);
    for (const c of Object.values(model.content)) add(c);
    for (const list of Object.values(model.versions)) for (const c of list) add(c);
    return map;
  }, [cards, model]);
  // A post's own address lands here with `?post=<id>` (migration 3, lib/social-hub/views/post-landing.ts):
  // open its side panel once, and take the parameter off the address.
  const landed = useRef(false);
  useEffect(() => {
    if (landed.current) return;
    landed.current = true;
    const url = new URL(window.location.href);
    const id = url.searchParams.get('post');
    if (!id) return;
    url.searchParams.delete('post');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`);
    if (allCards.has(id)) setOpen({ kind: 'post', id });
  }, [allCards]);
  const cardRecord = useMemo(() => Object.fromEntries(allCards), [allCards]);
  const ideaOf = (post: HubPost): HubIdea | null => {
    const ref = post.idea?.id;
    if (!ref) return null;
    return model.bench.find((b) => b.idea.id === ref || b.idea.id.endsWith(`:${ref}`))?.idea ?? null;
  };

  const openedPost = open?.kind === 'post' ? allCards.get(open.id) ?? null : null;
  const versions = openedPost?.post.idea ? model.versions[openedPost.post.idea.id] ?? [] : [];
  const shownPost = (versionId ? versions.find((v) => v.post.id === versionId) : null) ?? openedPost;
  const openedAny = open?.kind === 'idea' ? rowById.get(open.id) ?? null : null;
  const openedRow = openedAny?.idea ? openedAny : null;
  const openedIdeaRow = openedRow ? liveRow(openedRow) : null;
  const openedIdea = open?.kind === 'idea' ? openedIdeaRow?.idea ?? model.bench.find((b) => b.idea.id === open.id)?.idea ?? null : null;
  const closePanel = useCallback(() => { setOpen(null); setVersionId(null); }, []);
  const openPost = useCallback((id: string) => { setVersionId(null); setOpen({ kind: 'post', id }); }, []);

  function makeFromPanel(id: string) {
    setOpen(null);
    setTab('pool');
    setGroup(null);
    setConfirming(id);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.pl-row[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }

  // ── Words ──
  const many = noun.many;
  const sum = `${waiting.length} ${waiting.length === 1 ? noun.one : many} waiting · ${madeRows.length} made in the last 30 days`;
  const madeLine = 'A made one shows its post: click the mark to open it. Made posts are archived 30 days after they were made; nothing is deleted.';
  const ideasNote = wholeList
    ? `${cap(many)} in line for the next post, ${order === 'rank' ? 'best rank' : 'best'} first. The top of the list goes into it. Hold and drag ${article(noun.one)} ${noun.one} to move it; drop it above the pins to pin it. Each post made from the list has a row of its own. ${madeLine}`
    : `${cap(many)} and made posts in one order, best first. The top three waiting fill the next open slots. ${config.dragNeedsGroup ? `Pick a ${config.groupNoun === 'cities' ? 'city' : 'series'}, then hold` : 'Hold'} and drag ${article(noun.one)} ${noun.one} to move it; drop it above the pins to pin it. ${madeLine}`;
  const dragOn = moves.drag && (!config.dragNeedsGroup || group != null);
  const boardFrom = addDays(model.today, -BOARD_BACK_DAYS);
  const boardLast = addDays(model.today, BOARD_AHEAD_DAYS - 2);

  return (
    <div className="pl">
      <p className="pl-sum">{sum}</p>
      {/* Last Few Days and AI Events build each post from the whole list: a days-of-topics count means nothing there. */}
      {wholeList ? null : wildNeeds && slotsPerDay > 0 ? (
        <div className="pl-runway"><span>{wildCardRunwayLine(wildNeeds)}</span></div>
      ) : slotsPerDay > 0 ? (
        <div className="pl-runway">
          {rows.length ? (
            <>
              <span className="pl-runway__track"><span className="pl-runway__fill" style={{ width: `${Math.min(100, Math.round((runway / 7) * 100))}%` }} /></span>
              <span>Enough {many} for <b>{runway} {runway === 1 ? 'day' : 'days'}</b> of posts</span>
            </>
          ) : <span>No {many} left for upcoming posts</span>}
        </div>
      ) : (
        // No posting slots this week: say so, so an empty board and Up next read as the schedule, not a broken pool.
        <div className="pl-runway"><span>No posting slots this week. <a href={`/social/calendar?view=week&type=${model.vertical}`}>Set them in Calendar</a></span></div>
      )}
      {model.poolWeek ? (
        <p className="pl-week">
          Week of {model.poolWeek.label}. {model.poolWeek.editable ? 'Pin or archive events, then Rebuild post.' : 'This week’s post is out; next week’s pool fills Sunday at 12:00 PM.'}
        </p>
      ) : null}
      {/* Keyed: a progress strip handed down from a server page can arrive unvalidated, and React then asks for a key. */}
      {progress ? <Fragment key="progress">{progress}</Fragment> : null}

      <PoolBoard
        days={board}
        canBack={startDay > boardFrom}
        canAhead={startDay < boardLast}
        onBack={() => setStartDay((d) => addDays(d, -1))}
        onAhead={() => setStartDay((d) => addDays(d, 1))}
        cards={cardRecord}
        noun={noun.one}
        wholeList={wholeList}
        flashes={flashes}
        onOpenPost={(id) => { setVersionId(null); setOpen({ kind: 'post', id }); }}
        onOpenIdea={(id) => setOpen({ kind: 'idea', id })}
      />

      <PoolTabs
        tab={tab}
        onTab={setTab}
        count={rows.length}
        settings={settings != null}
        seed={!readOnly && seed ? seed({ disabled: full }) : undefined}
        seedOff={full ? `The pool holds ${POOL_CAP} ${many}, counting ones already made. Archive one to seed another.` : null}
      />

      {tab === 'settings' ? null : (
        <>
          <p className="pl-note">{ideasNote}</p>
          {groupTabs.length ? (
            <div className="pl-groups" role="group" aria-label={config.groupNoun === 'cities' ? 'Cities' : 'Series'}>
              <button type="button" className="pl-pill" aria-pressed={group == null} onClick={() => setGroup(null)}>All {config.groupNoun} <span className="pl-pill__n">{rows.length}</span></button>
              {groupTabs.map((t) => (
                <button key={t.name} type="button" className="pl-pill" aria-pressed={group === t.name} onClick={() => setGroup(t.name)}>{t.name} <span className="pl-pill__n">{t.n}</span></button>
              ))}
            </div>
          ) : null}
        </>
      )}

      {tab === 'settings' ? (
        <div id="pl-list" role="tabpanel" aria-labelledby="pl-tab-settings">{settings}</div>
      ) : (
        <div className="pl-panel" id="pl-list" role="tabpanel" aria-labelledby={`pl-tab-${tab}`} aria-live="polite">
          {review.length ? (
            <>
              <div className="pl-band pl-band--review">Needs you <span>{review.length === 1 ? 'A made post waits for your approval' : `${review.length} made posts wait for your approval`}</span></div>
              <ul className="pl-list pl-list--review">
                {review.map((r) => (
                  <li key={poolRowKey(r)}>
                    <PostRow row={r} card={allCards.get(r.post.id) ?? null} flash={flashes[r.post.id]} onOpen={() => openPost(r.post.id)} hidePos />
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {shown.length === 0 ? (
            <div className="pl-empty">
              <h3>No {many} waiting{group ? ` in ${group}` : ''}</h3>
              <p>{vertical === 'ai_events' ? 'The pool is empty until the Sunday run ranks the coming week.' : config.seedable ? `The nights have nothing to make from this pool. Seed ${article(noun.one)} ${noun.one}, or the next refill adds new ones.` : 'The nights have nothing to make from this pool until the next refill adds new ones.'}</p>
              {!readOnly && seed && !group ? seed({ disabled: full }) : null}
            </div>
          ) : (
            <>
              {upShown.length ? (
                <div className="pl-band pl-band--up"><i className="pl-band__live" aria-hidden="true" />Up next <span>{wholeList ? 'First in line for the next post' : upDays.length ? `Fills the open slots on ${upDays.join(', ')}` : 'No open slot in the next three weeks takes them yet'}</span></div>
              ) : null}
              <PoolQueue
                vertical={vertical}
                rows={queueRows}
                onOrder={onOrder}
                topN={model.slots.length}
                generate={moves.make ? askWith : undefined}
                enabled={dragOn}
                classes={{ list: 'pl-list', zone: 'pl-pinzone', grip: 'pl-grip' }}
                renderRow={(id, handle) => {
                  const found = rowById.get(id);
                  if (!found) return null;
                  const later = id === laterId ? <div className="pl-band pl-band--later">Later <span>{laterCount} {laterCount === 1 ? noun.one : many}</span></div> : null;
                  if (!found.idea) {
                    return (
                      <>
                        {later}
                        <PostRow row={found} card={allCards.get(found.post.id) ?? null} flash={flashes[found.post.id]} onOpen={() => openPost(found.post.id)} />
                      </>
                    );
                  }
                  const row = liveRow(found);
                  const made = row.made;
                  return (
                    <IdeaRow
                      row={row}
                      state={stateOf(row)}
                      pinned={pinnedOf(row)}
                      handle={handle}
                      moves={moves}
                      readOnly={readOnly}
                      confirming={confirming === id}
                      cost={costUsd}
                      daySpend={daySpend}
                      unknownCost={`Live model calls for this one ${noun.one}`}
                      busy={busy === id}
                      flash={flashes[id]}
                      pop={pops[id] === true}
                      leaving={leaving === id}
                      laterBand={later}
                      madeCard={made ? allCards.get(made.postId) ?? null : null}
                      onOpen={() => setOpen({ kind: 'idea', id })}
                      onOpenPost={() => { if (made) openPost(made.postId); }}
                      onPin={() => void pin(row)}
                      onArchive={() => archive(row)}
                      onMake={() => setConfirming((c) => (c === id ? null : id))}
                      onMakeYes={() => void makeIt(row)}
                      onMakeNo={() => setConfirming(null)}
                    />
                  );
                }}
              />
            </>
          )}
        </div>
      )}

      {openedIdea ? (
        <IdeaPanel
          idea={openedIdea}
          state={openedIdeaRow ? stateOf(openedIdeaRow) : 'idea'}
          run={panelRun(openedIdea, live)}
          now={tick}
          details={[
            ...(openedIdeaRow ? [['Where from', openedIdeaRow.source] as [string, string]] : []),
            ...(openedIdeaRow?.addedDaysAgo != null ? [['Added', openedIdeaRow.addedDaysAgo === 0 ? 'Today' : `${openedIdeaRow.addedDaysAgo} ${openedIdeaRow.addedDaysAgo === 1 ? 'day' : 'days'} ago`] as [string, string]] : []),
            ...(openedIdeaRow?.slot ? [['Fills', `${openedIdeaRow.slot.label} · ${openedIdeaRow.slot.makes}`] as [string, string]] : []),
            ...(openedIdeaRow?.made ? [['Made', [openedIdeaRow.made.stateWord, openedIdeaRow.made.when].filter(Boolean).join(' · ')] as [string, string]] : []),
            ...(openedIdeaRow ? [['Place', `${openedIdeaRow.position} of ${rows.length}`] as [string, string]] : []),
            ...(openedIdeaRow?.number ? [[order === 'rank' ? 'Rank' : 'Score', openedIdeaRow.number] as [string, string]] : []),
            ...(openedIdea.group ? [[config.groupNoun === 'cities' ? 'City' : 'Series', openedIdea.group] as [string, string]] : []),
          ]}
          pinned={openedIdeaRow ? pinnedOf(openedIdeaRow) : false}
          moves={openedIdeaRow ? moves : { pin: false, archive: false, make: false }}
          readOnly={readOnly}
          extras={ideaExtras?.(openedIdea)}
          onOpenPost={openedIdeaRow?.made ? () => openPost(openedIdeaRow.made!.postId) : undefined}
          onClose={closePanel}
          onMake={() => makeFromPanel(openedIdea.id)}
          onPin={() => { if (openedIdeaRow) void pin(openedIdeaRow); }}
          onArchive={() => { if (openedIdeaRow) archive(openedIdeaRow); }}
        />
      ) : null}
      {shownPost ? (
        <PostPanel
          card={shownPost}
          versions={versions}
          onVersion={setVersionId}
          state={madeRowState(shownPost.post, now)}
          meta={madeRows.find((m) => m.post.id === shownPost.post.id)?.meta.join(' · ') ?? null}
          idea={ideaOf(shownPost.post)}
          run={runForPost(shownPost.post, model.bench.map((b) => b.idea), live)}
          now={tick}
          readOnly={readOnly}
          extras={postExtras?.(shownPost.post)}
          onClose={closePanel}
        />
      ) : null}

      {toast ? (
        <div className={`pl-toast${toast.kind === 'note' ? ' pl-toast--note' : ''}`} role="status">
          {toast.kind === 'archive' ? (
            <>
              <span className="pl-toast__msg"><span className="pl-toast__tick"><Check className="pl-i" aria-hidden="true" /></span>Archived “{toast.title}”</span>
              <button type="button" onClick={undo}>Undo</button>
            </>
          ) : (
            <>
              <span className="pl-toast__msg">{toast.text}</span>
              <button type="button" onClick={() => setToast(null)}>Close</button>
            </>
          )}
        </div>
      ) : null}
      {ask && askWith ? (
        <GenerateConfirm
          generate={askWith}
          ideaId={ask.id}
          title={ask.title}
          reason={ask.reason}
          costUsd={ask.costUsd ?? costUsd}
          onDone={() => { setAsk(null); refresh(); }}
        />
      ) : null}
    </div>
  );
}
