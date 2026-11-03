import { describe, expect, it } from 'vitest';
import { isReorderableSlot, mergeSubsetOrder, moveItem, positionAnnouncement, reorderSlotLabel } from './slotReorder';

describe('moveItem', () => {
  const list = ['a', 'b', 'c', 'd'] as const;

  it('moves an item down and up', () => {
    expect(moveItem(list, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(list, 3, 1)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('moves to either end', () => {
    expect(moveItem(list, 1, 3)).toEqual(['a', 'c', 'd', 'b']);
    expect(moveItem(list, 2, 0)).toEqual(['c', 'a', 'b', 'd']);
  });

  it('never mutates the input and always returns a new array', () => {
    const input = ['a', 'b', 'c'];
    const same = moveItem(input, 1, 1);
    const moved = moveItem(input, 0, 2);
    expect(input).toEqual(['a', 'b', 'c']);
    expect(same).toEqual(input);
    expect(same).not.toBe(input);
    expect(moved).not.toBe(input);
  });

  it('clamps out-of-range indices and handles an empty list', () => {
    expect(moveItem(list, -5, 99)).toEqual(['b', 'c', 'd', 'a']);
    expect(moveItem([], 0, 1)).toEqual([]);
  });
});

describe('mergeSubsetOrder', () => {
  it('reorders the full set', () => {
    expect(mergeSubsetOrder(['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual(['c', 'a', 'b']);
  });

  it('lays a subset into the positions it already holds, others stay put', () => {
    // b and d swap; a, c, e (hidden by a filter, or newly added) keep their places.
    expect(mergeSubsetOrder(['a', 'b', 'c', 'd', 'e'], ['d', 'b'])).toEqual(['a', 'd', 'c', 'b', 'e']);
  });

  it('ignores ids the current list lacks and duplicate ids', () => {
    expect(mergeSubsetOrder(['a', 'b', 'c'], ['zz', 'c', 'c', 'a'])).toEqual(['c', 'b', 'a']);
  });
});

describe('slot helpers', () => {
  it('only the timed slots are reorderable', () => {
    expect(['0930', '1130', '1330'].every(isReorderableSlot)).toBe(true);
    expect(['BREAKDOWN', 'WAITLIST', 'OPEN_RENTAL', '', '0900'].some(isReorderableSlot)).toBe(false);
  });

  it('labels and announces', () => {
    expect(reorderSlotLabel('1130')).toBe('11:30');
    expect(positionAnnouncement('GBA1234X', 3, 7)).toBe('GBA1234X moved to position 3 of 7');
    expect(positionAnnouncement('', 1, 2)).toBe('Job moved to position 1 of 2');
  });
});
