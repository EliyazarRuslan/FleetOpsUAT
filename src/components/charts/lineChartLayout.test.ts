import { describe, expect, it } from 'vitest';
import { computeLineLayout, lineRuns } from './lineChartLayout';

const pts = (counts: (number | null)[]) => counts.map((count, i) => ({ date: `2026-10-0${i + 1}`, count }));

describe('lineRuns', () => {
  it('splits at null points', () => {
    expect(lineRuns(pts([1, 2, null, 3]))).toEqual([[0, 1], [3]]);
  });
  it('drops leading and trailing nulls', () => {
    expect(lineRuns(pts([null, 1, null]))).toEqual([[1]]);
  });
});

describe('computeLineLayout', () => {
  it('lifts the pen over a gap instead of drawing to zero', () => {
    const layout = computeLineLayout(pts([1, null, 2]), 560, String);
    expect(layout.path.match(/M/g)).toHaveLength(2);
    expect(layout.areas).toHaveLength(2);
  });
  it('uses whole-number ticks for small counts', () => {
    const layout = computeLineLayout(pts([1, 2, 1]), 560, String);
    expect(layout.ticks.map((t) => t.value)).toEqual([0, 1, 2]);
  });
});
