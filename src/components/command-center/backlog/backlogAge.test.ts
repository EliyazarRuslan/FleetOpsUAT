import { describe, expect, it } from 'vitest';
import { AGE_BUCKET_META, bucketFor, pageWindow } from './backlogAge';

describe('bucketFor', () => {
  it('maps days onto the age buckets', () => {
    expect(bucketFor(null)).toBeNull();
    expect(bucketFor(0)).toBe('fresh');
    expect(bucketFor(3)).toBe('aging');
    expect(bucketFor(1)).toBe('fresh');
    expect(bucketFor(2)).toBe('aging');
    expect(bucketFor(4)).toBe('stale');
    expect(bucketFor(6)).toBe('stale');
    expect(bucketFor(7)).toBe('critical');
    expect(bucketFor(30)).toBe('critical');
  });

  it('labels the buckets 0-1d / 2-3d / 4-6d / 7+d', () => {
    expect(Object.values(AGE_BUCKET_META).map((m) => m.label)).toEqual(['0–1d', '2–3d', '4–6d', '7+d']);
  });
});

describe('pageWindow', () => {
  it('clamps a page past the end back onto the last page', () => {
    const w = pageWindow([1, 2, 3, 4, 5, 6, 7], 9);
    expect(w).toMatchObject({ pageCount: 2, current: 1, start: 5 });
    expect(w.visible).toEqual([6, 7]);
  });
});
