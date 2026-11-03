'use client';

import { useReducer, useRef, type CSSProperties, type Dispatch, type KeyboardEvent, type PointerEvent } from 'react';
import { mergeSubsetOrder, positionAnnouncement } from '@/lib/slotReorder';
import {
  INITIAL_REORDER_STATE,
  droppedOrder,
  orderRows,
  reorderReducer,
  rowOffset,
  type ReorderAction,
  type ReorderAvailability,
  type ReorderState,
} from './slotReorderState';

/** Event handlers spread onto a row's grip handle. */
export interface ReorderHandleEvents {
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLElement>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
  onBlur: () => void;
}

/** Everything one row needs to render its handle and live-preview offset. */
export interface RowReorder {
  id: string;
  /** 1-based run-order position in the whole list (ignoring sort / paging). */
  position: number;
  total: number;
  lifted: boolean;
  /** Present only when reordering is enabled. */
  events: ReorderHandleEvents | null;
  style: CSSProperties | undefined;
  /** Transition classes while a drag preview runs (row, detail row, card). */
  motionClass: string;
  /** Lifted look for the picked-up row or card. */
  liftClass: string;
}

/** What a drop asks the caller to persist. */
export interface RunOrderSave {
  /** The rows on screen (all of them, or one page) in their new order. */
  orderedIds: string[];
  movedId: string;
  /** The whole list's new order — for the optimistic cache write. */
  fullOrder: string[];
}

interface Ctx {
  state: ReorderState;
  dispatch: Dispatch<ReorderAction>;
  /** Ids of the rows on screen, in run order. */
  ids: string[];
  /** Run-order index of the first row on screen (a paged list). */
  offset: number;
  total: number;
  plateOf: (id: string) => string;
  startY: { current: number };
  commit: (orderedIds: string[], movedId: string) => void;
}

/** Height of every row unit (job row + any open detail row) in `ids` order. */
function measureUnits(handle: HTMLElement, ids: readonly string[]): number[] {
  const list = handle.closest('[data-reorder-list]');
  const byId = new Map<string, number>();
  list?.querySelectorAll<HTMLElement>('[data-reorder-unit]').forEach((el) => {
    const id = el.dataset.reorderUnit ?? '';
    byId.set(id, (byId.get(id) ?? 0) + el.getBoundingClientRect().height);
  });
  return ids.map((id) => byId.get(id) ?? 0);
}

/** Put focus back on the moved row's handle once React has re-ordered the DOM. */
function refocus(handle: HTMLElement, id: string): void {
  const list = handle.closest('[data-reorder-list]');
  requestAnimationFrame(() => {
    list?.querySelectorAll<HTMLElement>('[data-reorder-handle]').forEach((el) => {
      if (el.dataset.reorderHandle === id) el.focus({ preventScroll: true });
    });
  });
}

const announce = (ctx: Ctx, id: string, index: number) => positionAnnouncement(ctx.plateOf(id), ctx.offset + index + 1, ctx.total);

function drop(ctx: Ctx): void {
  const drag = ctx.state.drag;
  if (!drag) return;
  if (ctx.ids[drag.from] !== drag.id) {
    ctx.dispatch({ type: 'cancel', announcement: 'The list changed while moving — try again.' });
    return;
  }
  const next = droppedOrder(ctx.ids, drag);
  const announcement = next ? announce(ctx, drag.id, drag.to) : `${ctx.plateOf(drag.id)} dropped. Position unchanged.`;
  ctx.dispatch({ type: 'drop', pending: next, announcement });
  if (next) ctx.commit(next, drag.id);
}

function cancel(ctx: Ctx): void {
  const drag = ctx.state.drag;
  if (!drag) return;
  ctx.dispatch({
    type: 'cancel',
    announcement: `Reorder cancelled. ${ctx.plateOf(drag.id)} stays at position ${ctx.offset + drag.from + 1} of ${ctx.total}.`,
  });
}

const STEP: Record<string, (to: number, last: number) => number> = {
  ArrowUp: (to) => Math.max(0, to - 1),
  ArrowDown: (to, last) => Math.min(last, to + 1),
  Home: () => 0,
  End: (_to, last) => last,
};

function lift(ctx: Ctx, e: KeyboardEvent<HTMLElement>, id: string, index: number): void {
  e.preventDefault();
  const announcement = `Picked up ${ctx.plateOf(id)}, position ${ctx.offset + index + 1} of ${ctx.total}. Use the arrow keys to move, Space or Enter to drop, Escape to cancel.`;
  ctx.dispatch({ type: 'lift', mode: 'keyboard', id, from: index, heights: measureUnits(e.currentTarget, ctx.ids), announcement });
}

function onKey(ctx: Ctx, e: KeyboardEvent<HTMLElement>, id: string, index: number): void {
  const drag = ctx.state.drag;
  const pickKey = e.key === ' ' || e.key === 'Enter';
  if (!drag) {
    if (pickKey) lift(ctx, e, id, index);
    return;
  }
  if (drag.id !== id) return;
  const step = STEP[e.key];
  if (step) {
    e.preventDefault();
    const to = step(drag.to, ctx.ids.length - 1);
    ctx.dispatch({ type: 'step', to, announcement: announce(ctx, id, to) });
  } else if (pickKey) {
    e.preventDefault();
    drop(ctx);
    refocus(e.currentTarget, id);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    cancel(ctx);
  }
}

function handleEvents(ctx: Ctx, id: string, index: number): ReorderHandleEvents {
  return {
    onPointerDown: (e) => {
      if (e.button !== 0 || ctx.state.drag) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      ctx.startY.current = e.clientY;
      ctx.dispatch({ type: 'lift', mode: 'pointer', id, from: index, heights: measureUnits(e.currentTarget, ctx.ids), announcement: '' });
    },
    onPointerMove: (e) => {
      if (ctx.state.drag?.mode === 'pointer') ctx.dispatch({ type: 'pointer', dy: e.clientY - ctx.startY.current });
    },
    onPointerUp: () => { if (ctx.state.drag?.mode === 'pointer') drop(ctx); },
    onPointerCancel: () => cancel(ctx),
    onKeyDown: (e) => onKey(ctx, e, id, index),
    onBlur: () => { if (ctx.state.drag?.mode === 'keyboard' && ctx.state.drag.id === id) cancel(ctx); },
  };
}

const MOTION = 'transition-transform duration-150 ease-out motion-reduce:transition-none';
const LIFTED = 'relative z-10 bg-[var(--color-primary-50)] shadow-raised outline-2 -outline-offset-2 outline-[var(--color-primary)]';

function rowReorder(ctx: Ctx, enabled: boolean, id: string, index: number, position: number): RowReorder {
  const drag = ctx.state.drag;
  const lifted = drag?.id === id;
  const offset = drag ? rowOffset(drag, index) : 0;
  const pointerLifted = lifted && drag?.mode === 'pointer';
  return {
    id,
    position,
    total: ctx.total,
    lifted,
    events: enabled ? handleEvents(ctx, id, index) : null,
    style: drag ? { transform: `translateY(${offset}px)` } : undefined,
    motionClass: drag && !pointerLifted ? MOTION : '',
    liftClass: lifted ? LIFTED : '',
  };
}

/**
 * Drag-to-reorder for one list: pointer (mouse / touch / pen on the grip)
 * and keyboard (Space/Enter lift, arrows move, Space/Enter drop, Escape
 * cancel), a transform-only live preview, an aria-live announcer and an
 * optimistic save. `rows` is the list in its run order; `ordered` adds any
 * just-dropped move. `row(item, index)` serves a list shown whole;
 * `bind(visible, offset)` a paged one (moves stay within the page).
 */
export function useRunOrder<T extends { id: string }>(input: {
  helpId: string;
  rows: readonly T[];
  availability: ReorderAvailability;
  plateOf: (row: T) => string;
  save: (vars: RunOrderSave, onSettled: () => void) => void;
}) {
  const [state, dispatch] = useReducer(reorderReducer, INITIAL_REORDER_STATE);
  const startY = useRef(0);
  const ordered = orderRows(input.rows, state.pending);
  const allIds = ordered.map((r) => r.id);
  const plates = new Map(ordered.map((r) => [r.id, input.plateOf(r) || 'Job']));
  const positions = new Map(allIds.map((id, i) => [id, i + 1]));
  const commit = (orderedIds: string[], movedId: string) =>
    input.save({ orderedIds, movedId, fullOrder: mergeSubsetOrder(allIds, orderedIds) }, () => dispatch({ type: 'settle', pending: orderedIds }));
  const enabled = input.availability.kind === 'enabled';
  const bind = (visible: readonly T[], offset = 0) => {
    const ctx: Ctx = { state, dispatch, ids: visible.map((r) => r.id), offset, total: allIds.length, plateOf: (id) => plates.get(id) ?? 'Job', startY, commit };
    return (item: T, index: number) => rowReorder(ctx, enabled, item.id, index, positions.get(item.id) ?? offset + index + 1);
  };
  return {
    availability: input.availability,
    ordered,
    dragging: state.drag !== null,
    announcement: state.announcement,
    helpId: input.helpId,
    bind,
    row: bind(ordered),
  };
}

export type RunOrderApi<T extends { id: string } = { id: string }> = ReturnType<typeof useRunOrder<T>>;
