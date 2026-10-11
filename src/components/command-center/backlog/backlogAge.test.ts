import { describe, expect, it } from 'vitest';
import { bucketFor, pageWindow } from './backlogAge';

describe('bucketFor', () => {
  it('maps days onto the age buckets', () => {
    expect(bucketFor(null)).toBeNull();
    expect(bucketFor(0)).toBe('fresh');
    expect(bucketFor(3)).toBe('aging');
    expect(bucketFor(7)).toBe('stale');
    expect(bucketFor(30)).toBe('critical');
  });
});

describe('pageWindow', () => {
  it('clamps a page past the end back onto the last page', () => {
    const w = pageWindow([1, 2, 3, 4, 5, 6, 7], 9);
    expect(w).toMatchObject({ pageCount: 2, current: 1, start: 5 });
    expect(w.visible).toEqual([6, 7]);
  });
});
