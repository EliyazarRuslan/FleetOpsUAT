import { describe, expect, it } from 'vitest';
import {
  CHART_LINE_TYPE,
  fillDailyGaps,
  hasChartData,
  integerAxis,
  legendOrder,
  ratioPct,
  tooltipRows,
} from './theme';

const SERIES = [
  { key: 'a', label: 'Alpha', color: 'red' },
  { key: 'b', label: 'Beta', color: 'blue' },
  { key: 'c', label: 'Gamma', color: 'green' },
];

describe('integerAxis', () => {
  it('gives whole-number ticks for small counts', () => {
    const axis = integerAxis(3);
    expect(axis.ticks.every((t) => Number.isInteger(t))).toBe(true);
    expect(axis.max).toBeGreaterThanOrEqual(3);
    expect(axis.ticks[0]).toBe(0);
    expect(axis.ticks.at(-1)).toBe(axis.max);
  });

  it('never repeats a tick when the peak is 1', () => {
    const { ticks } = integerAxis(1);
    expect(new Set(ticks).size).toBe(ticks.length);
    expect(ticks).toEqual([0, 1]);
  });

  it('falls back to a 0..1 axis when there is no data', () => {
    expect(integerAxis(0).ticks).toEqual([0, 1]);
  });

  it('uses a round step for larger counts', () => {
    const axis = integerAxis(37);
    expect(axis.ticks).toEqual([0, 10, 20, 30, 40]);
  });
});

describe('ratioPct', () => {
  it('returns null when the denominator is zero', () => {
    expect(ratioPct(0, 0)).toBeNull();
    expect(ratioPct(3, 0)).toBeNull();
  });
  it('returns a percentage otherwise', () => {
    expect(ratioPct(1, 4)).toBe(25);
  });
  it('treats non-finite input as no data', () => {
    expect(ratioPct(Number.NaN, 4)).toBeNull();
  });
});

describe('legendOrder', () => {
  it('keeps series order for grouped charts', () => {
    expect(legendOrder(SERIES, false).map((s) => s.key)).toEqual(['a', 'b', 'c']);
  });
  it('lists the top of the stack first for stacked charts', () => {
    expect(legendOrder(SERIES, true).map((s) => s.key)).toEqual(['c', 'b', 'a']);
  });
  it('does not mutate the input', () => {
    legendOrder(SERIES, true);
    expect(SERIES[0].key).toBe('a');
  });
});

describe('tooltipRows', () => {
  it('lists every series, even missing ones, and totals the known values', () => {
    const { rows, total } = tooltipRows(SERIES, { a: 2, c: 5 }, true);
    expect(rows.map((r) => r.key)).toEqual(['c', 'b', 'a']);
    expect(rows.find((r) => r.key === 'b')?.value).toBeNull();
    expect(total).toBe(7);
  });
  it('returns a null total when nothing is known', () => {
    expect(tooltipRows(SERIES, {}, false).total).toBeNull();
  });
});

describe('hasChartData', () => {
  it('is false for no rows', () => {
    expect(hasChartData([], ['a'])).toBe(false);
  });
  it('is false when every value is null or zero', () => {
    expect(hasChartData([{ a: null }, { a: 0 }], ['a'])).toBe(false);
  });
  it('is true when any value is non-zero', () => {
    expect(hasChartData([{ a: null }, { a: 2 }], ['a'])).toBe(true);
  });
});

describe('fillDailyGaps', () => {
  it('inserts null rows for missing calendar days', () => {
    const rows = [
      { date: '2026-10-01', rate: 50 },
      { date: '2026-10-04', rate: 60 },
    ];
    const out = fillDailyGaps(rows, 'date', ['rate']);
    expect(out.map((r) => r.date)).toEqual(['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04']);
    expect(out[1].rate).toBeNull();
    expect(out[3].rate).toBe(60);
  });
  it('accepts datetime strings and keeps order', () => {
    const rows = [
      { date: '2026-10-01T00:00:00.000Z', rate: 1 },
      { date: '2026-10-02T00:00:00.000Z', rate: 2 },
    ];
    expect(fillDailyGaps(rows, 'date', ['rate'])).toHaveLength(2);
  });
  it('returns the input when it is empty', () => {
    expect(fillDailyGaps([], 'date', ['rate'])).toEqual([]);
  });
});

describe('CHART_LINE_TYPE', () => {
  it('never smooths', () => {
    expect(CHART_LINE_TYPE).toBe('linear');
  });
});
