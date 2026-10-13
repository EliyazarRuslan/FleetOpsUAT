// Pure state for drag-to-reorder inside a timed slot panel: the reducer the
// panel hook drives, the transform maths for the live preview, the
// optimistic cache transform and the "why is reorder off" rule.
import type { NeedsYouCategory } from '@/components/command-center/needsYou';
import { isReorderableSlot, mergeSubsetOrder, moveItem } from '@/lib/slotReorder';
import type { DetailingJob, DetailingResponse } from './types';

export type DragMode = 'keyboard' | 'pointer';

/** A row that is picked up. Rows keep their DOM order while it is active —
 *  the preview is transform-only — so focus and scroll never jump. */
export interface ActiveDrag {
  mode: DragMode;
  id: string;
  from: number;
  to: number;
  /** Height of every row unit (job row + its open detail row), in list order. */
  heights: number[];
  /** Pointer travel since pick-up (pointer mode only). */
  dy: number;
}

export interface ReorderState {
  drag: ActiveDrag | null;
  /** Order dropped but not yet confirmed by the server — rendered meanwhile
   *  so the rows never flash back before the cache update lands. */
  pending: string[] | null;
  /** Polite live-region text. */
  announcement: string;
}

export type ReorderAction =
  | { type: 'lift'; mode: DragMode; id: string; from: number; heights: number[]; announcement: string }
  | { type: 'step'; to: number; announcement: string }
  | { type: 'pointer'; dy: number }
  | { type: 'drop'; pending: string[] | null; announcement: string }
  | { type: 'cancel'; announcement: string }
  | { type: 'settle'; pending: string[] };

export const INITIAL_REORDER_STATE: ReorderState = { drag: null, pending: null, announcement: '' };

/** Index the dragged row should land on after `dy` pixels of pointer travel:
 *  it passes a neighbour once its edge crosses that neighbour's midpoint. */
export function targetIndex(heights: readonly number[], from: number, dy: number): number {
  const dir = dy > 0 ? 1 : -1;
  let to = from;
  let travelled = 0;
  for (let i = from + dir; i >= 0 && i < heights.length; i += dir) {
    if (Math.abs(dy) <= travelled + heights[i] / 2) break;
    travelled += heights[i];
    to = i;
  }
  return to;
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** Keep pointer travel inside the list so the lifted row is never dragged
 *  past the first / last row (and clipped by the scroller). */
export function clampTravel(heights: readonly number[], from: number, dy: number): number {
  const up = sum(heights.slice(0, from));
  const down = sum(heights.slice(from + 1));
  return Math.min(Math.max(dy, -up), down);
}

/** Distance the dragged row travels to sit at `to`. */
function travel(heights: readonly number[], from: number, to: number): number {
  if (to > from) return sum(heights.slice(from + 1, to + 1));
  if (to < from) return -sum(heights.slice(to, from));
  return 0;
}

/** translateY (px) of the row at `index` while `drag` is active. */
export function rowOffset(drag: ActiveDrag, index: number): number {
  const { from, to, heights } = drag;
  if (index === from) return drag.mode === 'pointer' ? drag.dy : travel(heights, from, to);
  const lifted = heights[from] ?? 0;
  if (from < to && index > from && index <= to) return -lifted;
  if (to < from && index >= to && index < from) return lifted;
  return 0;
}

export function reorderReducer(state: ReorderState, action: ReorderAction): ReorderState {
  switch (action.type) {
    case 'lift': {
      const { mode, id, from, heights, announcement } = action;
      return { ...state, drag: { mode, id, from, to: from, heights, dy: 0 }, announcement };
    }
    case 'step':
      return state.drag ? { ...state, drag: { ...state.drag, to: action.to }, announcement: action.announcement } : state;
    case 'pointer': {
      if (!state.drag) return state;
      const { heights, from } = state.drag;
      const dy = clampTravel(heights, from, action.dy);
      return { ...state, drag: { ...state.drag, dy, to: targetIndex(heights, from, dy) } };
    }
    case 'drop':
      return { drag: null, pending: action.pending ?? state.pending, announcement: action.announcement };
    case 'cancel':
      // A stale blur/cancel after a drop must not overwrite its announcement.
      return state.drag ? { ...state, drag: null, announcement: action.announcement } : state;
    case 'settle':
      return state.pending === action.pending ? { ...state, pending: null } : state;
  }
}

/** The dropped order of `ids`, or null when nothing moved. */
export function droppedOrder(ids: readonly string[], drag: ActiveDrag): string[] | null {
  return drag.from === drag.to ? null : moveItem(ids, drag.from, drag.to);
}

/** Rows in the pending order (when one is in flight), else as given. */
export function orderRows<T extends { id: string }>(rows: readonly T[], pending: readonly string[] | null): T[] {
  if (!pending) return [...rows];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return mergeSubsetOrder(rows.map((r) => r.id), pending).flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
}

/** Optimistic cache transform: one board payload with `slot` re-sequenced. */
export function applySlotOrder(
  data: DetailingResponse | undefined,
  slot: string,
  orderedIds: readonly string[],
): DetailingResponse | undefined {
  // Optional chain all the way: other ['detailing', …] queries (Early starts)
  // are not board payloads and must pass through untouched.
  const jobs: DetailingJob[] | undefined = data?.data?.slots?.[slot];
  if (!data || !jobs) return data;
  return { ...data, data: { ...data.data, slots: { ...data.data.slots, [slot]: orderRows(jobs, orderedIds) } } };
}

export type ReorderAvailability =
  | { kind: 'off' }
  | { kind: 'disabled'; reason: string }
  | { kind: 'enabled' };

/** Why a list's run order is off right now — the handle's tooltip. */
export const RUN_ORDER_BLOCKED = {
  permission: 'You do not have permission to change the run order',
  sort: 'Clear the column sort to reorder',
  needsYou: 'Clear the Needs-you filter to reorder',
  filter: 'Clear the Job PIC filter and search to reorder',
} as const;

/**
 * Whether a list offers drag-to-reorder: permission first, then the first
 * active blocker (a sort, filter or search that makes the list partial or
 * re-ordered), else enabled.
 */
export function runOrderAvailability(input: {
  canReorder: boolean;
  blockers?: readonly (string | null | false | undefined)[];
}): ReorderAvailability {
  if (!input.canReorder) return { kind: 'disabled', reason: RUN_ORDER_BLOCKED.permission };
  const reason = (input.blockers ?? []).find((b): b is string => typeof b === 'string' && b !== '');
  return reason ? { kind: 'disabled', reason } : { kind: 'enabled' };
}

/** Whether a timed slot panel offers drag-to-reorder, and why not when it can't. */
export function reorderAvailability(input: {
  slotKey: string;
  canReorder: boolean;
  sortActive: boolean;
  needsYouFilter: NeedsYouCategory | null;
}): ReorderAvailability {
  if (!isReorderableSlot(input.slotKey)) return { kind: 'off' };
  return runOrderAvailability({
    canReorder: input.canReorder,
    blockers: [input.sortActive && RUN_ORDER_BLOCKED.sort, input.needsYouFilter && RUN_ORDER_BLOCKED.needsYou],
  });
}

/** Tooltip copy for a disabled handle; null when enabled or off. */
export function disabledReasonOf(availability: ReorderAvailability): string | null {
  return availability.kind === 'disabled' ? availability.reason : null;
}
