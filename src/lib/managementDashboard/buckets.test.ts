import { describe, expect, it } from 'vitest';
import { bucketKeys, bucketLabel, bucketOf, weekMonday } from './buckets';

describe('buckets', () => {
  it('day keys are every date in the window', () => {
    expect(bucketKeys('2026-09-28', '2026-10-02', 'day')).toEqual([
      '2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02',
    ]);
    expect(bucketOf('2026-09-04', 'day')).toBe('2026-09-04');
  });

  it('week keys are Monday-start ISO weeks covering the window', () => {
    expect(bucketKeys('2026-09-02', '2026-09-15', 'week')).toEqual(['2026-W36', '2026-W37', '2026-W38']);
    expect(bucketOf('2026-09-06', 'week')).toBe('2026-W36'); // Sunday belongs to the Mon 31 Aug week
    expect(bucketOf('2026-08-31', 'week')).toBe('2026-W36');
    expect(bucketOf('2026-09-07', 'week')).toBe('2026-W37');
  });

  it('week keys cross a year boundary', () => {
    expect(bucketOf('2027-01-01', 'week')).toBe('2026-W53');
    expect(weekMonday('2026-W36')).toBe('2026-08-31');
  });

  it('month keys', () => {
    expect(bucketKeys('2026-07-15', '2026-09-01', 'month')).toEqual(['2026-07', '2026-08', '2026-09']);
    expect(bucketOf('2026-09-04', 'month')).toBe('2026-09');
  });

  it('single-day windows produce one key at every grain', () => {
    expect(bucketKeys('2026-09-04', '2026-09-04', 'day')).toEqual(['2026-09-04']);
    expect(bucketKeys('2026-09-04', '2026-09-04', 'week')).toEqual(['2026-W36']);
    expect(bucketKeys('2026-09-04', '2026-09-04', 'month')).toEqual(['2026-09']);
  });

  it('labels', () => {
    expect(bucketLabel('2026-09-04', 'day')).toBe('4 Sep');
    expect(bucketLabel('2026-W36', 'week')).toBe('31 Aug–6 Sep'); // Mon–Sun: the week includes the weekend
    expect(bucketLabel('2026-09', 'month')).toBe('Sep 26');
  });
});
