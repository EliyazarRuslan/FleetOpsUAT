import { describe, expect, it } from 'vitest';
import { parseWindow } from './filters';

const sp = (o: Record<string, string>) => new URLSearchParams(o);

describe('parseWindow', () => {
  it('defaults to the current month, day grain, all categories', () => {
    const w = parseWindow(sp({}), '2026-09-04');
    expect(w).toEqual({ from: '2026-09-01', to: '2026-09-30', grain: 'day', cat: 'all', month: '2026-09' });
  });
  it('month param sets from/to', () => {
    expect(parseWindow(sp({ month: '2026-02' }), '2026-09-04')).toMatchObject({ from: '2026-02-01', to: '2026-02-28', month: '2026-02' });
  });
  it('from/to override month; month becomes the from month', () => {
    expect(parseWindow(sp({ month: '2026-09', from: '2026-07-10', to: '2026-08-05', grain: 'week' }), '2026-09-04'))
      .toEqual({ from: '2026-07-10', to: '2026-08-05', grain: 'week', cat: 'all', month: '2026-07' });
  });
  it('rejects bad grain / cat / order', () => {
    expect(() => parseWindow(sp({ grain: 'year' }), '2026-09-04')).toThrow();
    expect(() => parseWindow(sp({ cat: 'x' }), '2026-09-04')).toThrow();
    expect(() => parseWindow(sp({ from: '2026-09-10', to: '2026-09-01' }), '2026-09-04')).toThrow();
  });
  it('caps a window at 400 days', () => {
    expect(() => parseWindow(sp({ from: '2024-01-01', to: '2026-01-01' }), '2026-09-04')).toThrow();
  });
  it('ignores unrelated params such as tab and tv', () => {
    expect(parseWindow(sp({ tab: 'jobs', tv: '1' }), '2026-09-04').month).toBe('2026-09');
  });
});
