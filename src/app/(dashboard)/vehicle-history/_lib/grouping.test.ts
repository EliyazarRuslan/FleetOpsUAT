import { describe, it, expect } from 'vitest';
import { groupEventsByMonth, UNDATED_KEY } from './grouping';
import type { VehicleTimelineEvent } from './types';

const event = (id: string, at: string): VehicleTimelineEvent => ({
  id,
  at,
  type: 'job',
  title: `Event ${id}`,
});

describe('groupEventsByMonth', () => {
  it('returns nothing for an empty list', () => {
    expect(groupEventsByMonth([])).toEqual([]);
  });

  it('labels a month in the "Month YYYY" form', () => {
    const [group] = groupEventsByMonth([event('a', '2026-07-22T06:00:00.000Z')]);
    expect(group.key).toBe('2026-07');
    expect(group.label).toBe('July 2026');
  });

  it('keeps months in first-seen order and events in their incoming order', () => {
    const groups = groupEventsByMonth([
      event('a', '2026-07-22T06:00:00.000Z'),
      event('b', '2026-07-02T06:00:00.000Z'),
      event('c', '2026-06-30T06:00:00.000Z'),
    ]);

    expect(groups.map((g) => g.key)).toEqual(['2026-07', '2026-06']);
    expect(groups[0].events.map((e) => e.id)).toEqual(['a', 'b']);
    expect(groups[1].events.map((e) => e.id)).toEqual(['c']);
  });

  it('merges a month split across pages into one bucket', () => {
    const groups = groupEventsByMonth([
      event('a', '2026-07-22T06:00:00.000Z'),
      event('b', '2026-06-30T06:00:00.000Z'),
      event('c', '2026-07-01T06:00:00.000Z'),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0].events.map((e) => e.id)).toEqual(['a', 'c']);
  });

  it('buckets by Singapore time, not UTC', () => {
    // 2026-07-31T17:00Z is 2026-08-01 01:00 in SGT — it belongs to August.
    const [group] = groupEventsByMonth([event('a', '2026-07-31T17:00:00.000Z')]);
    expect(group.key).toBe('2026-08');
    expect(group.label).toBe('August 2026');
  });

  it('collects unparseable timestamps into an undated bucket', () => {
    const groups = groupEventsByMonth([event('a', '2026-07-22T06:00:00.000Z'), event('b', 'not-a-date')]);

    expect(groups.map((g) => g.key)).toEqual(['2026-07', UNDATED_KEY]);
    expect(groups[1].label).toBe('Undated');
  });

  it('does not mutate the input events array', () => {
    const input = [event('a', '2026-07-22T06:00:00.000Z')] as const;
    groupEventsByMonth(input);
    expect(input).toHaveLength(1);
  });
});
