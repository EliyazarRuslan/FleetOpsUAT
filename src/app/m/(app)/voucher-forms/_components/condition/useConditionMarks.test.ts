/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { marksReducer, useConditionMarks, type MarksState } from './useConditionMarks';
import { markNumbers, markSummary, pinTone, viewCounts } from './markModel';
import { mark, uuid } from './conditionTestUtils';

const state = (marks = [mark(1), mark(2, { view: 'FRONT' })]): MarksState => ({ marks, deleted: null });

describe('marksReducer', () => {
  it('adds a NEW minor scratch at a clamped, 4 dp point without touching the old array', () => {
    const before = state();
    const after = marksReducer(before, { type: 'add', id: uuid(9), view: 'TOP', x: 1.2, y: 0.123456 });
    expect(before.marks).toHaveLength(2);
    expect(after.marks.at(-1)).toMatchObject({ id: uuid(9), view: 'TOP', x: 1, y: 0.1235, status: 'NEW', severity: 'MINOR', damageType: 'SCRATCH' });
  });

  it('moves and updates immutably', () => {
    const before = state();
    const moved = marksReducer(before, { type: 'move', id: uuid(1), x: 0.2, y: 0.3 });
    expect(moved.marks[0]).toMatchObject({ x: 0.2, y: 0.3 });
    expect(before.marks[0]).toMatchObject({ x: 0.45 });
    const updated = marksReducer(moved, { type: 'update', id: uuid(1), patch: { severity: 'MAJOR', note: 'deep' } });
    expect(updated.marks[0]).toMatchObject({ severity: 'MAJOR', note: 'deep' });
    expect(updated.marks[1]).toBe(moved.marks[1]);
  });

  it('deletes and undoes back into the same slot', () => {
    const three = state([mark(1), mark(2), mark(3)]);
    const del = marksReducer(three, { type: 'delete', id: uuid(2) });
    expect(del.marks.map((m) => m.id)).toEqual([uuid(1), uuid(3)]);
    const undone = marksReducer(del, { type: 'undo' });
    expect(undone.marks.map((m) => m.id)).toEqual([uuid(1), uuid(2), uuid(3)]);
    expect(undone.deleted).toBeNull();
    expect(marksReducer(undone, { type: 'undo' })).toBe(undone);
  });

  it('keeps baseline marks fixed: no move, no delete, only Still there / Repaired', () => {
    const base = state([mark(1, { status: 'PRE_EXISTING', fromBaseline: true })]);
    expect(marksReducer(base, { type: 'move', id: uuid(1), x: 0, y: 0 })).toBe(base);
    expect(marksReducer(base, { type: 'delete', id: uuid(1) })).toBe(base);
    expect(marksReducer(base, { type: 'update', id: uuid(1), patch: { severity: 'MAJOR' } })).toBe(base);
    const resolved = marksReducer(base, { type: 'update', id: uuid(1), patch: { status: 'RESOLVED', damageType: 'TEAR' } });
    expect(resolved.marks[0]).toMatchObject({ status: 'RESOLVED', damageType: 'DENT' });
    expect(marksReducer(base, { type: 'update', id: uuid(1), patch: { status: 'NEW' } })).toBe(base);
  });
});

describe('useConditionMarks', () => {
  it('numbers in creation order across views and counts per view', () => {
    const { result } = renderHook(() => useConditionMarks([mark(1), mark(2, { view: 'FRONT' })]));
    let id = '';
    act(() => {
      id = result.current.add('LEFT', 0.5, 0.5);
    });
    expect(result.current.numbers.get(id)).toBe(3);
    expect(result.current.counts).toMatchObject({ LEFT: 2, FRONT: 1, TOP: 0 });
    act(() => result.current.remove(uuid(1)));
    expect(result.current.numbers.get(id)).toBe(2);
    expect(result.current.lastDeleted?.id).toBe(uuid(1));
    act(() => result.current.undo());
    expect(result.current.numbers.get(id)).toBe(3);
  });
});

describe('markModel', () => {
  it('maps state to pin tone', () => {
    expect(pinTone({ status: 'NEW', severity: 'MINOR' })).toBe('minor');
    expect(pinTone({ status: 'NEW', severity: 'MAJOR' })).toBe('major');
    expect(pinTone({ status: 'PRE_EXISTING', severity: 'MAJOR' })).toBe('existing');
    expect(pinTone({ status: 'RESOLVED', severity: 'MINOR' })).toBe('resolved');
  });

  it('summarises a mark with its zone', () => {
    expect(markSummary('CAR', mark(1, { severity: 'MAJOR' }), 3)).toBe('3 · Front door (L) · Dent · Major');
    expect(markSummary('CAR', mark(1, { status: 'RESOLVED' }), 1)).toBe('1 · Front door (L) · Dent · Minor · Repaired');
    expect(markNumbers([mark(4), mark(2)]).get(uuid(2))).toBe(2);
    expect(viewCounts([mark(1), mark(2, { view: 'INTERIOR' })]).INTERIOR).toBe(1);
  });
});
