import { describe, expect, it } from 'vitest';
import type { DetailingJob, DetailingResponse } from './types';
import {
  INITIAL_REORDER_STATE,
  applySlotOrder,
  clampTravel,
  disabledReasonOf,
  droppedOrder,
  orderRows,
  reorderAvailability,
  reorderReducer,
  rowOffset,
  targetIndex,
  type ActiveDrag,
} from './slotReorderState';

const HEIGHTS = [40, 40, 80, 40];
const drag = (over: Partial<ActiveDrag> = {}): ActiveDrag => ({ mode: 'keyboard', id: 'b', from: 1, to: 1, heights: HEIGHTS, dy: 0, ...over });

describe('targetIndex', () => {
  it('stays put until the row passes a neighbour midpoint', () => {
    expect(targetIndex(HEIGHTS, 1, 0)).toBe(1);
    expect(targetIndex(HEIGHTS, 1, 39)).toBe(1); // 80px row: midpoint at 40
    expect(targetIndex(HEIGHTS, 1, 41)).toBe(2);
    expect(targetIndex(HEIGHTS, 1, 101)).toBe(3);
    expect(targetIndex(HEIGHTS, 1, -21)).toBe(0);
    expect(targetIndex(HEIGHTS, 1, -19)).toBe(1);
  });

  it('never leaves the list', () => {
    expect(targetIndex(HEIGHTS, 1, 10_000)).toBe(3);
    expect(targetIndex(HEIGHTS, 1, -10_000)).toBe(0);
  });
});

describe('clampTravel', () => {
  it('limits travel to the rows above and below', () => {
    expect(clampTravel(HEIGHTS, 1, -500)).toBe(-40);
    expect(clampTravel(HEIGHTS, 1, 500)).toBe(120);
    expect(clampTravel(HEIGHTS, 1, 15)).toBe(15);
  });
});

describe('rowOffset', () => {
  it('slides the lifted row by the rows it passes (keyboard)', () => {
    const d = drag({ to: 3 });
    expect(rowOffset(d, 1)).toBe(120);
    expect(rowOffset(d, 0)).toBe(0);
    expect(rowOffset(d, 2)).toBe(-40);
    expect(rowOffset(d, 3)).toBe(-40);
  });

  it('opens a gap above when moving up', () => {
    const d = drag({ from: 2, id: 'c', to: 0 });
    expect(rowOffset(d, 2)).toBe(-80);
    expect(rowOffset(d, 0)).toBe(80);
    expect(rowOffset(d, 1)).toBe(80);
    expect(rowOffset(d, 3)).toBe(0);
  });

  it('follows the pointer exactly in pointer mode', () => {
    expect(rowOffset(drag({ mode: 'pointer', dy: 57, to: 2 }), 1)).toBe(57);
  });
});

describe('reorderReducer', () => {
  it('lift → step → drop keeps the pending order until settled', () => {
    let st = reorderReducer(INITIAL_REORDER_STATE, { type: 'lift', mode: 'keyboard', id: 'b', from: 1, heights: HEIGHTS, announcement: 'up' });
    expect(st.drag).toMatchObject({ id: 'b', from: 1, to: 1 });
    st = reorderReducer(st, { type: 'step', to: 2, announcement: 'moved' });
    expect(st.drag?.to).toBe(2);
    expect(st.announcement).toBe('moved');
    const pending = ['a', 'c', 'b', 'd'];
    st = reorderReducer(st, { type: 'drop', pending, announcement: 'dropped' });
    expect(st.drag).toBeNull();
    expect(st.pending).toBe(pending);
    // A settle for an older drop does not clear a newer pending order.
    expect(reorderReducer(st, { type: 'settle', pending: [...pending] }).pending).toBe(pending);
    expect(reorderReducer(st, { type: 'settle', pending }).pending).toBeNull();
  });

  it('pointer moves clamp and retarget; cancel restores', () => {
    let st = reorderReducer(INITIAL_REORDER_STATE, { type: 'lift', mode: 'pointer', id: 'b', from: 1, heights: HEIGHTS, announcement: '' });
    st = reorderReducer(st, { type: 'pointer', dy: 999 });
    expect(st.drag).toMatchObject({ dy: 120, to: 3 });
    st = reorderReducer(st, { type: 'cancel', announcement: 'cancelled' });
    expect(st.drag).toBeNull();
    expect(st.pending).toBeNull();
  });

  it('ignores moves when nothing is lifted', () => {
    expect(reorderReducer(INITIAL_REORDER_STATE, { type: 'step', to: 2, announcement: 'x' })).toBe(INITIAL_REORDER_STATE);
    expect(reorderReducer(INITIAL_REORDER_STATE, { type: 'pointer', dy: 3 })).toBe(INITIAL_REORDER_STATE);
    expect(reorderReducer(INITIAL_REORDER_STATE, { type: 'cancel', announcement: 'x' })).toBe(INITIAL_REORDER_STATE);
  });
});

describe('droppedOrder / orderRows', () => {
  it('returns null when nothing moved', () => {
    expect(droppedOrder(['a', 'b'], drag({ from: 1, to: 1 }))).toBeNull();
    expect(droppedOrder(['a', 'b', 'c'], drag({ from: 0, to: 2 }))).toEqual(['b', 'c', 'a']);
  });

  it('applies a pending order without mutating the rows', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const out = orderRows(rows, ['c', 'a', 'b']);
    expect(out.map((r) => r.id)).toEqual(['c', 'a', 'b']);
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(orderRows(rows, null)).not.toBe(rows);
  });
});

describe('applySlotOrder', () => {
  const job = (id: string) => ({ id }) as DetailingJob;
  const board = (): DetailingResponse => ({
    success: true,
    data: { date: '2026-10-13', slots: { '0930': [job('a'), job('b'), job('c')], '1130': [job('x')] }, summary: { total: 4, picCount: 0, completed: 0 }, pics: [] },
  });

  it('re-sequences one slot immutably', () => {
    const before = board();
    const after = applySlotOrder(before, '0930', ['c', 'a', 'b']);
    expect(after?.data.slots['0930'].map((j) => j.id)).toEqual(['c', 'a', 'b']);
    expect(before.data.slots['0930'].map((j) => j.id)).toEqual(['a', 'b', 'c']);
    expect(after?.data.slots['1130']).toBe(before.data.slots['1130']);
  });

  it('passes through an empty cache or an unknown slot', () => {
    expect(applySlotOrder(undefined, '0930', ['a'])).toBeUndefined();
    const b = board();
    expect(applySlotOrder(b, '1330', ['a'])).toBe(b);
  });
});

describe('reorderAvailability', () => {
  const base = { slotKey: '0930', canReorder: true, sortActive: false, needsYouFilter: null };

  it('is off outside the timed slots', () => {
    expect(reorderAvailability({ ...base, slotKey: 'BREAKDOWN' })).toEqual({ kind: 'off' });
  });

  it('explains every disabled state', () => {
    expect(disabledReasonOf(reorderAvailability({ ...base, sortActive: true }))).toBe('Clear the column sort to reorder');
    expect(disabledReasonOf(reorderAvailability({ ...base, needsYouFilter: 'overdue' as never }))).toMatch(/Needs-you filter/);
    expect(disabledReasonOf(reorderAvailability({ ...base, canReorder: false }))).toMatch(/permission/);
  });

  it('is enabled otherwise', () => {
    expect(reorderAvailability(base)).toEqual({ kind: 'enabled' });
    expect(disabledReasonOf({ kind: 'enabled' })).toBeNull();
  });
});

describe('applySlotOrder on a non-board payload', () => {
  it('passes the Early-starts list through untouched', () => {
    const earlyStarts = { cutoff: '08:30', amount: 25, items: [] };
    expect(applySlotOrder(earlyStarts as never, '0930', ['a'])).toBe(earlyStarts);
  });
});
