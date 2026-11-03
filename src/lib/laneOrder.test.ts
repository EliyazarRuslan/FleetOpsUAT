import { describe, expect, it } from 'vitest';
import { isLaneSection, laneRanksOf, LANE_SECTIONS, sortByLaneRank, withLaneRank } from './laneOrder';

const row = (id: string, laneRank?: number | null) => ({ id, laneRank });

describe('sortByLaneRank', () => {
  it('puts ranked rows first by rank, then unranked rows in their given order', () => {
    const rows = [row('a'), row('b', 2), row('c'), row('d', 1), row('e', null)];
    expect(sortByLaneRank(rows).map((r) => r.id)).toEqual(['d', 'b', 'a', 'c', 'e']);
  });

  it('keeps the given order when nothing is ranked (today’s default order)', () => {
    const rows = [row('x'), row('y', null), row('z')];
    expect(sortByLaneRank(rows).map((r) => r.id)).toEqual(['x', 'y', 'z']);
  });

  it('is stable for equal ranks and never mutates the input', () => {
    const rows = [row('a', 1), row('b', 1), row('c')];
    const before = rows.map((r) => r.id);
    expect(sortByLaneRank(rows).map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(rows.map((r) => r.id)).toEqual(before);
    expect(sortByLaneRank(rows)).not.toBe(rows);
  });
});

describe('laneRanksOf / withLaneRank', () => {
  it('ranks a full order 1..n', () => {
    expect([...laneRanksOf(['c', 'a', 'b'])]).toEqual([['c', 1], ['a', 2], ['b', 3]]);
  });

  it('returns a new row only when its rank changes', () => {
    const ranks = laneRanksOf(['a', 'b']);
    const a = row('a', 5);
    const b = row('b', 2);
    const other = row('z', 9);
    expect(withLaneRank(a, ranks)).toEqual({ id: 'a', laneRank: 1 });
    expect(withLaneRank(a, ranks)).not.toBe(a);
    expect(withLaneRank(b, ranks)).toBe(b);
    expect(withLaneRank(other, ranks)).toBe(other);
  });
});

describe('isLaneSection', () => {
  it('accepts every section and rejects slots, Cancelled and junk', () => {
    for (const s of LANE_SECTIONS) expect(isLaneSection(s)).toBe(true);
    expect(isLaneSection('0930')).toBe(false);
    expect(isLaneSection('CANCELLED')).toBe(false);
    expect(isLaneSection('RETURNS')).toBe(false);
    expect(isLaneSection(7)).toBe(false);
  });
});
