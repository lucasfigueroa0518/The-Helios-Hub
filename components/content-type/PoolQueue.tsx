'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';

import { GenerateConfirm } from '@/components/content-type/GenerateConfirm';
import { postQueue } from '@/components/content-type/queue-post';
import type { NextSlot, TopVerdict } from '@/lib/content-type/pool-binding';
import type { GenerateIdea } from '@/lib/content-type/queue-client';

/**
 * The pool as one draggable list (idea pool standard, 2026-10-21; one list, D9 2026-12-15): hold a card and glide it to
 * a new place, like a music queue. Every card moves, made or not, a made post's own row too (D2); only a card being
 * made stays put. Pins are the Pin button's (D3, Tommy: "if they're pinned then you can drag them above and below other
 * pinned posts. it's just a UX rule."): a pinned card moves only among the pins, an unpinned one only among the
 * unpinned; a drag never pins or unpins. The server works the position out from the neighbours
 * (lib/content-type/idea-queue.ts), so a stale page can never write a wrong number. Every drop also sends the order as
 * the person now sees it and the next slot, so the bookings follow it (D7, lib/content-type/pool-follow.ts).
 * An idea with nothing made that lands in today's top slots asks "Generate this now?" before anything is spent.
 */

/**
 * Press and hold anywhere on a row to pick it up, its buttons and made mark included (Tommy, 2026-12-15: "a click
 * anywhere should open it as well, a click and hold anywhere should enable a drag"). A quick click still does what it
 * did (opens the row, or the button's own action); the click a drop ends with is swallowed (SortableRow). Only text
 * fields and a `[data-no-drag]` part (a row being made) never start a drag.
 * Mouse and touch are separate sensors (phones, 2026-12-10): a pointer sensor lets the page start scrolling during the
 * hold, and the browser then cancels the drag mid-move. The touch sensor holds the page still once the row is up
 * (its touchmove listener is not passive), and a finger that moves before the hold ends is a scroll, as before.
 */
const startsDrag = (target: EventTarget | null) => !(target as HTMLElement | null)?.closest?.('input, select, textarea, [contenteditable="true"], [data-no-drag]');
class RowMouseSensor extends MouseSensor {
  static activators = [{ eventName: 'onMouseDown' as const, handler: ({ nativeEvent }: { nativeEvent: MouseEvent }) => nativeEvent.button === 0 && startsDrag(nativeEvent.target) }];
}
class RowTouchSensor extends TouchSensor {
  static activators = [{ eventName: 'onTouchStart' as const, handler: ({ nativeEvent }: { nativeEvent: TouchEvent }) => nativeEvent.touches.length === 1 && startsDrag(nativeEvent.target) }];
}

/** How long a press must last before it picks the row up, and how far a finger or mouse may wander meanwhile. */
const HOLD = { delay: 180, tolerance: 8 };
/** A finger holds a little longer, so a flick is always a scroll. */
const TOUCH_HOLD = { delay: 260, tolerance: 8 };
/** Dragging near the top or bottom fifth of the screen scrolls the page. */
const AUTO_SCROLL = { threshold: { x: 0, y: 0.18 }, acceleration: 14 };

export type QueueClasses = { list: string; grip: string };
const RH: QueueClasses = { list: 'rh-rest__list rh-rest__list--queue', grip: 'rh-row__grip' };

/** A card in the list: an idea, or a made post's own row (its id is its move id, postMoveId; never pinned). */
export type QueueRow = { id: string; pinned: boolean; hasContent: boolean; title: string };

/** A drop may land only beside cards of its own kind (D3): pins among pins, the rest among the rest. */
export function sameRun(rows: ReadonlyMap<string, Pick<QueueRow, 'pinned'>>, active: string, over: string): boolean {
  return (rows.get(active)?.pinned === true) === (rows.get(over)?.pinned === true);
}

/**
 * Where a drop lands and what it writes (D3, D7), pure. `live`: the list as shown; `to`: the dragged card's index in
 * the new order. A pin is reordered with the other pins (`reorder-pins`, the pins in their new order, wherever non-pin
 * rows sit); any other card is placed between its nearest unpinned neighbours. The order sent for the booking follow is
 * the whole new list.
 */
export function dropPlan(live: readonly string[], rows: ReadonlyMap<string, Pick<QueueRow, 'pinned'>>, active: string, over: string):
  | { next: string[]; to: number; write: { action: 'reorder-pins'; order: string[] } | { action: 'place'; aboveId: string | null; belowId: string | null; up: boolean } }
  | null {
  if (active === over || !sameRun(rows, active, over)) return null;
  const from = live.indexOf(active);
  const at = live.indexOf(over);
  if (from < 0 || at < 0) return null;
  const next = arrayMove([...live], from, at);
  const to = next.indexOf(active);
  if (rows.get(active)?.pinned) return { next, to, write: { action: 'reorder-pins', order: next.filter((id) => rows.get(id)?.pinned) } };
  const side = (i: number) => (i >= 0 && i < next.length && !rows.get(next[i]!)?.pinned ? next[i]! : null);
  return { next, to, write: { action: 'place', aboveId: side(to - 1), belowId: side(to + 1), up: to < from } };
}

/**
 * The pool's top is bound to the next slot (lib/content-type/pool-binding.ts; every type, D7). `judge` says what a
 * drop on top does; the drag's writes carry the order and the next slot so the schedule follows (bookings swap).
 */
export type QueueBinding = { judge: (row: QueueRow) => TopVerdict; nextSlot: NextSlot | null };

export function PoolQueue({ vertical, rows, topN, enabled, generate, classes, renderRow, onOrder, bind }: {
  vertical: string;
  rows: QueueRow[];
  /** Today's quota: the first N places are the day's slots. */
  topN: number;
  /** Dragging is on for this list (Stories only inside one series). */
  enabled: boolean;
  /** Generate one idea, for the types that can (the page is handed it). */
  generate?: GenerateIdea;
  /** Class names for the page's own design system (the Social Hub pages use `sh-`); the defaults are the type pages' `rh-`. */
  classes?: Partial<QueueClasses>;
  renderRow: (id: string, handle: ReactNode) => ReactNode;
  /** The list's order as the person sees it, on every change (a drop, before the server answers): the page's top follows it. */
  onOrder?: (ids: string[]) => void;
  /** The top is bound to the next slot. */
  bind?: QueueBinding;
}) {
  const router = useRouter();
  const cls = { ...RH, ...classes };
  const ids = useMemo(() => rows.map((r) => r.id), [rows]);
  const [order, setOrder] = useState(ids);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<QueueRow | null>(null);
  /** A drop on top waiting for "Generate this now?": the move is written only on Yes. */
  const [askingTop, setAskingTop] = useState<{ row: QueueRow; slot: NextSlot; write: () => Promise<void> } | null>(null);
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  useEffect(() => setOrder(ids), [ids]);
  // Until the effect above catches up with a fresh read, show only rows that still exist (new ones at the end).
  const live = useMemo(() => [...order.filter((id) => byId.has(id)), ...ids.filter((id) => !order.includes(id))], [order, ids, byId]);
  useEffect(() => onOrder?.(live), [live, onOrder]);
  // D3: while a card is held, only cards of its own run (pins, or the rest) make room for it.
  const collision: CollisionDetection = (args) => closestCenter({
    ...args,
    droppableContainers: args.droppableContainers.filter((c) => sameRun(byId, String(args.active.id), String(c.id))),
  });

  const sensors = useSensors(
    useSensor(RowMouseSensor, { activationConstraint: HOLD }),
    useSensor(RowTouchSensor, { activationConstraint: TOUCH_HOLD }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragStart(e: DragStartEvent) {
    setError(null);
    // A small tick under the finger when the row comes up (phones that have it).
    if (e.activatorEvent instanceof TouchEvent || (typeof TouchEvent !== 'undefined' && e.activatorEvent?.type === 'touchstart')) navigator.vibrate?.(8);
  }
  async function onDragEnd(e: DragEndEvent) {
    const active = String(e.active.id);
    const plan = e.over ? dropPlan(live, byId, active, String(e.over.id)) : null;
    if (!plan) return;
    const { next, to } = plan;
    const row = byId.get(active)!;
    // Up next counts every card, made or not (D9): the place is the card's index in the list.
    const place = to;
    // The order the person now sees, so the bookings follow it (D7).
    const follow = bind ? { poolOrder: next, nextSlot: bind.nextSlot ? { nyDate: bind.nextSlot.nyDate, slot: bind.nextSlot.slot } : null } : {};
    const write = async () => {
      const note = plan.write.action === 'reorder-pins'
        ? await postQueue({ vertical, action: 'reorder-pins', order: plan.write.order, ...follow })
        : await postQueue({ vertical, action: 'place', ideaId: active, aboveId: plan.write.aboveId, belowId: plan.write.belowId, up: plan.write.up, ...follow });
      if (note) setError(note);
    };
    // The top is bound to the next slot (pool-binding.ts). Refused: the drag goes back. Asked: nothing is written until Yes.
    const verdict = bind && place === 0 ? bind.judge(row) : { kind: 'ok' as const };
    if (verdict.kind === 'refuse') {
      setOrder(ids);
      setError(verdict.message);
      return;
    }
    setOrder(next);
    if (verdict.kind === 'ask' && generate) {
      setAskingTop({ row, slot: verdict.slot, write });
      return;
    }
    try {
      await write();
      if (place < topN && !row.hasContent && generate) setAsking(row);
      router.refresh();
    } catch (err) {
      setOrder(ids);
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  if (!enabled) {
    return <ul className={cls.list.replace(' rh-rest__list--queue', '')}>{live.map((id) => <li key={id}>{renderRow(id, null)}</li>)}</ul>;
  }
  return (
    <>
      <DndContext id={`queue-${vertical}`} sensors={sensors} autoScroll={AUTO_SCROLL} collisionDetection={collision} onDragStart={onDragStart} onDragEnd={onDragEnd}>
        <SortableContext items={live} strategy={verticalListSortingStrategy}>
          <ul className={cls.list}>
            {live.map((id) => (
              <SortableRow key={id} id={id} pinned={byId.get(id)?.pinned === true} title={byId.get(id)?.title ?? ''} grip={cls.grip} renderRow={renderRow} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {error ? <p className="rh-run-status is-failed" role="alert">{error}</p> : null}
      {askingTop && generate ? (
        <GenerateConfirm
          generate={generate}
          ideaId={askingTop.row.id}
          title={askingTop.row.title}
          reason="next"
          slotLabel={askingTop.slot.label}
          before={askingTop.write}
          onNo={() => { setAskingTop(null); setOrder(ids); }}
          onDone={() => { setAskingTop(null); router.refresh(); }}
        />
      ) : null}
      {asking && generate ? <GenerateConfirm generate={generate} ideaId={asking.id} title={asking.title} reason="top" onDone={() => { setAsking(null); router.refresh(); }} /> : null}
    </>
  );
}

function SortableRow({ id, pinned, title, grip, renderRow }: { id: string; pinned: boolean; title: string; grip: string; renderRow: (id: string, handle: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition, position: 'relative', zIndex: isDragging ? 2 : undefined };
  // A drag ends with a click on the row it started on; that click must not open the row.
  const droppedAt = useRef(0);
  useEffect(() => {
    if (!isDragging) return undefined;
    return () => { droppedAt.current = Date.now(); };
  }, [isDragging]);
  const { onKeyDown, ...pointer } = (listeners ?? {}) as Record<string, (event: never) => void>;
  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      data-grip=""
      className={grip}
      aria-label={`Move ${title}. Space to pick up, arrow keys to move, space to drop. Or press and hold the row.`}
      title={pinned ? 'Hold anywhere on the row to reorder it among the pins (Unpin takes it off them)' : 'Hold anywhere on the row and drag to move it in the queue'}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={onKeyDown as never}
      {...attributes}
    >
      <GripVertical size={16} />
    </button>
  );
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={isDragging ? 'rh-queue-item is-dragging' : 'rh-queue-item'}
      {...(pointer as object)}
      onClickCapture={(e) => {
        if (Date.now() - droppedAt.current < 300) {
          e.stopPropagation();
          e.preventDefault();
        }
      }}
    >
      {renderRow(id, handle)}
    </li>
  );
}
