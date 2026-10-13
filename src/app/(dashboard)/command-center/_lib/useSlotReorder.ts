'use client';

import { useReducer, useRef, type CSSProperties, type Dispatch, type KeyboardEvent, type PointerEvent } from 'react';
import { positionAnnouncement } from '@/lib/slotReorder';
import type { DetailingJob } from './types';
import { s } from './constants';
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
import { useReorderMutation } from './useReorderMutation';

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
  /** 1-based run-order position (the slot's own order, ignoring column sort). */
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

interface Ctx {
  state: ReorderState;
  dispatch: Dispatch<ReorderAction>;
  ids: string[];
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

function drop(ctx: Ctx): void {
  const drag = ctx.state.drag;
  if (!drag) return;
  const plate = ctx.plateOf(drag.id);
  if (ctx.ids[drag.from] !== drag.id) {
    ctx.dispatch({ type: 'cancel', announcement: 'The slot changed while moving — try again.' });
    return;
  }
  const next = droppedOrder(ctx.ids, drag);
  const announcement = next
    ? positionAnnouncement(plate, drag.to + 1, ctx.ids.length)
    : `${plate} dropped. Position unchanged.`;
  ctx.dispatch({ type: 'drop', pending: next, announcement });
  if (next) ctx.commit(next, drag.id);
}

function cancel(ctx: Ctx): void {
  const drag = ctx.state.drag;
  if (!drag) return;
  ctx.dispatch({
    type: 'cancel',
    announcement: `Reorder cancelled. ${ctx.plateOf(drag.id)} stays at position ${drag.from + 1} of ${ctx.ids.length}.`,
  });
}

const STEP: Record<string, (to: number, last: number) => number> = {
  ArrowUp: (to) => Math.max(0, to - 1),
  ArrowDown: (to, last) => Math.min(last, to + 1),
  Home: () => 0,
  End: (_to, last) => last,
};

function onKey(ctx: Ctx, e: KeyboardEvent<HTMLElement>, id: string, index: number): void {
  const drag = ctx.state.drag;
  const pickKey = e.key === ' ' || e.key === 'Enter';
  if (!drag) {
    if (!pickKey) return;
    e.preventDefault();
    const plate = ctx.plateOf(id);
    const announcement = `Picked up ${plate}, position ${index + 1} of ${ctx.ids.length}. Use the arrow keys to move, Space or Enter to drop, Escape to cancel.`;
    ctx.dispatch({ type: 'lift', mode: 'keyboard', id, from: index, heights: measureUnits(e.currentTarget, ctx.ids), announcement });
    return;
  }
  if (drag.id !== id) return;
  const step = STEP[e.key];
  if (step) {
    e.preventDefault();
    const to = step(drag.to, ctx.ids.length - 1);
    ctx.dispatch({ type: 'step', to, announcement: positionAnnouncement(ctx.plateOf(id), to + 1, ctx.ids.length) });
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

function rowReorder(ctx: Ctx, enabled: boolean, job: DetailingJob, index: number, position: number): RowReorder {
  const drag = ctx.state.drag;
  const lifted = drag?.id === job.id;
  const offset = drag ? rowOffset(drag, index) : 0;
  const pointerLifted = lifted && drag?.mode === 'pointer';
  return {
    id: job.id,
    position,
    total: ctx.ids.length,
    lifted,
    events: enabled ? handleEvents(ctx, job.id, index) : null,
    style: drag ? { transform: `translateY(${offset}px)` } : undefined,
    motionClass: drag && !pointerLifted ? MOTION : '',
    liftClass: lifted ? LIFTED : '',
  };
}

/**
 * Drag-to-reorder for one timed slot panel: pointer (mouse / touch / pen on
 * the grip) and keyboard (Space/Enter lift, arrows move, Space/Enter drop,
 * Escape cancel), a transform-only live preview, an aria-live announcer and
 * an optimistic save. `ordered` is the slot in its run order (pending drop
 * applied) — the panel sorts / filters from it.
 */
export function useSlotReorder(input: { slotKey: string; date: string; jobs: DetailingJob[]; availability: ReorderAvailability }) {
  const [state, dispatch] = useReducer(reorderReducer, INITIAL_REORDER_STATE);
  const startY = useRef(0);
  const mutation = useReorderMutation(input.date, input.slotKey);
  const ordered = orderRows(input.jobs, state.pending);
  const ids = ordered.map((j) => j.id);
  const plates = new Map(ordered.map((j) => [j.id, s(j.vehicleNumber) || 'Job']));
  const positions = new Map(ids.map((id, i) => [id, i + 1]));
  const commit = (orderedIds: string[], movedId: string) =>
    mutation.mutate({ orderedIds, movedId }, { onSettled: () => dispatch({ type: 'settle', pending: orderedIds }) });
  const ctx: Ctx = { state, dispatch, ids, plateOf: (id) => plates.get(id) ?? 'Job', startY, commit };
  const enabled = input.availability.kind === 'enabled';
  return {
    availability: input.availability,
    ordered,
    dragging: state.drag !== null,
    announcement: state.announcement,
    helpId: `slot-reorder-help-${input.slotKey}`,
    row: (job: DetailingJob, index: number) => rowReorder(ctx, enabled, job, index, positions.get(job.id) ?? index + 1),
  };
}

export type SlotReorderApi = ReturnType<typeof useSlotReorder>;
