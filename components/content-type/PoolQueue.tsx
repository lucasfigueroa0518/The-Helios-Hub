'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useDroppable, useSensor, useSensors, type DragEndEvent, type DragOverEvent, type DragStartEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';

import { GenerateConfirm } from '@/components/content-type/GenerateConfirm';
import { postQueue } from '@/components/content-type/queue-post';
import type { NextSlot, TopVerdict } from '@/lib/content-type/pool-binding';
import type { GenerateIdea } from '@/lib/content-type/queue-client';

/**
 * The idea queue as a draggable list (idea pool standard, 2026-10-21): grab a row by its handle and glide it to a
 * new place, like a music queue. Dropped above the pins it becomes a pin (the pin zone says so while you drag);
 * a pin dropped below the pins is unpinned and stays where it landed. The server works the position out from the
 * neighbours (lib/content-type/idea-queue.ts), so a stale page can never write a wrong number.
 * An idea with nothing made that lands in today's top slots asks "Generate this now?" before anything is spent.
 */

/**
 * Press and hold anywhere on a row to pick it up. A quick click still opens the row, and the row's own buttons (Pin, Archive,
 * Generate) and links never start a drag.
 * Mouse and touch are separate sensors (phones, 2026-12-10): a pointer sensor lets the page start scrolling during the
 * hold, and the browser then cancels the drag mid-move. The touch sensor holds the page still once the row is up
 * (its touchmove listener is not passive), and a finger that moves before the hold ends is a scroll, as before.
 */
const startsDrag = (target: EventTarget | null) => !(target as HTMLElement | null)?.closest?.('button:not([data-grip]), a, input, select, textarea, summary, [data-no-drag]');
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

export type QueueClasses = { list: string; zone: string; grip: string };
const RH: QueueClasses = { list: 'rh-rest__list rh-rest__list--queue', zone: 'rh-pinzone', grip: 'rh-row__grip' };

/** `fixed`: a row that is not an idea (the pool's made-post rows, R7). It never moves, and no move names it as a neighbour. */
export type QueueRow = { id: string; pinned: boolean; hasContent: boolean; title: string; fixed?: boolean };

/**
 * Evergreen pools (lib/content-type/pool-binding.ts): the top of the pool is bound to the next slot. `judge` says what a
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
  /** Evergreen pools: the top is bound to the next slot. */
  bind?: QueueBinding;
}) {
  const router = useRouter();
  const cls = { ...RH, ...classes };
  const ids = useMemo(() => rows.map((r) => r.id), [rows]);
  const [order, setOrder] = useState(ids);
  const [dragging, setDragging] = useState<string | null>(null);
  const [willPin, setWillPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<QueueRow | null>(null);
  /** An evergreen drop on top waiting for "Generate this now?": the move is written only on Yes. */
  const [askingTop, setAskingTop] = useState<{ row: QueueRow; slot: NextSlot; write: () => Promise<void> } | null>(null);
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  useEffect(() => setOrder(ids), [ids]);
  // Until the effect above catches up with a fresh read, show only rows that still exist (new ones at the end).
  const live = useMemo(() => [...order.filter((id) => byId.has(id)), ...ids.filter((id) => !order.includes(id))], [order, ids, byId]);
  useEffect(() => onOrder?.(live), [live, onOrder]);
  const pinnedCount = live.filter((id) => byId.get(id)?.pinned).length;

  const sensors = useSensors(
    useSensor(RowMouseSensor, { activationConstraint: HOLD }),
    useSensor(RowTouchSensor, { activationConstraint: TOUCH_HOLD }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragStart(e: DragStartEvent) {
    setDragging(String(e.active.id));
    setError(null);
    // A small tick under the finger when the row comes up (phones that have it).
    if (e.activatorEvent instanceof TouchEvent || (typeof TouchEvent !== 'undefined' && e.activatorEvent?.type === 'touchstart')) navigator.vibrate?.(8);
  }
  function onDragOver(e: DragOverEvent) {
    const active = String(e.active.id);
    const over = e.over ? String(e.over.id) : null;
    if (over === 'pin-zone') return setWillPin(true);
    const at = over ? live.indexOf(over) : -1;
    setWillPin(at >= 0 && at < pinnedCount && !byId.get(active)?.pinned);
  }

  async function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    setWillPin(false);
    const active = String(e.active.id);
    const over = e.over ? String(e.over.id) : null;
    if (!over || active === over) return;
    const from = live.indexOf(active);
    const wasPinned = byId.get(active)?.pinned === true;
    const toZone = over === 'pin-zone';
    const next = toZone ? [active, ...live.filter((id) => id !== active)] : arrayMove(live, from, live.indexOf(over));
    const to = next.indexOf(active);
    const nowPinned = toZone || to < pinnedCount;
    const row = byId.get(active)!;
    // Today's slots count ideas only: a made post's fixed row ahead of it takes no place.
    const place = next.slice(0, to).filter((id) => !byId.get(id)?.fixed).length;
    // Evergreen: the order the person now sees, so the schedule follows it (fixed rows are not ideas).
    const follow = bind ? { poolOrder: next.filter((id) => !byId.get(id)?.fixed), nextSlot: bind.nextSlot ? { nyDate: bind.nextSlot.nyDate, slot: bind.nextSlot.slot } : null } : {};
    const write = async () => {
      let note: string | null;
      if (nowPinned) {
        if (!wasPinned) await postQueue({ vertical, action: 'pin', ideaId: active });
        note = await postQueue({ vertical, action: 'reorder-pins', order: next.slice(0, pinnedCount + (wasPinned ? 0 : 1)), ...follow });
      } else {
        // The nearest idea on each side: a fixed row (a made post's own row) is not in the queue.
        const side = (step: -1 | 1) => {
          for (let i = to + step; i >= 0 && i < next.length; i += step) {
            const r = byId.get(next[i]!);
            if (r?.fixed) continue;
            return r && !r.pinned ? r.id : null;
          }
          return null;
        };
        note = await postQueue({ vertical, action: 'place', ideaId: active, aboveId: side(-1), belowId: side(1), up: to < from, ...follow });
      }
      if (note) setError(note);
    };
    // Evergreen: the top is bound to the next slot (pool-binding.ts). Refused: the drag goes back. Asked: nothing is written until Yes.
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
      <DndContext id={`queue-${vertical}`} sensors={sensors} autoScroll={AUTO_SCROLL} collisionDetection={closestCenter} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => { setDragging(null); setWillPin(false); }}>
        {dragging ? <PinZone active={willPin} className={cls.zone} /> : null}
        <SortableContext items={live} strategy={verticalListSortingStrategy}>
          <ul className={cls.list}>
            {live.map((id) => (
              <SortableRow key={id} id={id} pinned={byId.get(id)?.pinned === true} fixed={byId.get(id)?.fixed === true} title={byId.get(id)?.title ?? ''} grip={cls.grip} renderRow={renderRow} />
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

function PinZone({ active, className }: { active: boolean; className: string }) {
  const { setNodeRef } = useDroppable({ id: 'pin-zone' });
  return (
    <div ref={setNodeRef} className={`${className}${active ? ' is-active' : ''}`} aria-live="polite">
      {active ? 'Drop to pin it to the top of the queue' : 'Drag above the pins to pin'}
    </div>
  );
}

function SortableRow({ id, pinned, fixed, title, grip, renderRow }: { id: string; pinned: boolean; fixed: boolean; title: string; grip: string; renderRow: (id: string, handle: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: fixed });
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
      title={pinned ? 'Hold anywhere on the row to reorder the pins, or drag below them to unpin' : 'Hold anywhere on the row and drag to move it in the queue'}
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
      {renderRow(id, fixed ? null : handle)}
    </li>
  );
}
