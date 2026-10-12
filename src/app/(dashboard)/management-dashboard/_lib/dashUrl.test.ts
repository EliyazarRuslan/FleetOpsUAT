import { describe, expect, it, vi, afterEach } from 'vitest';
import { readDashState, buildDashUrl, toQuery, tvStartIndex } from './dashUrl';
afterEach(() => vi.useRealTimers());
const read = (q = '') => { const p = new URLSearchParams(q); return readDashState(k => p.get(k), '2026-09'); };
describe('dashboard date defaults', () => {
  it('defaults the current month to Singapore month-to-date', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-09-10T17:00:00Z'));
    expect(read()).toMatchObject({ from: '2026-09-01', to: '2026-09-11' });
  });
  it('retains whole historical months and explicit custom ranges', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-09-11T00:00:00Z'));
    expect(read('month=2026-08')).toMatchObject({ from: undefined, to: undefined });
    expect(read('from=2026-09-01&to=2026-09-30')).toMatchObject({ to: '2026-09-30' });
    expect(read('tab=incentives')).toMatchObject({ from: undefined, to: undefined });
  });
  it('round trips the visible window in a shared URL', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-09-11T00:00:00Z'));
    const state = read();
    expect(read(buildDashUrl(state).split('?')[1])).toEqual(state);
    expect(toQuery(state)).toContain('from=2026-09-01&to=2026-09-11');
  });
  it('handles the Singapore month boundary and partial custom ranges', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-08-31T16:00:00Z'));
    expect(read()).toMatchObject({ from: '2026-09-01', to: '2026-09-01' });
    expect(read('from=2026-09-03')).toMatchObject({ from: '2026-09-03', to: undefined });
    expect(read('to=2026-09-25')).toMatchObject({ from: undefined, to: '2026-09-25' });
  });
});
describe('TV mode entry', () => {
  it('keeps the viewed tab in the TV link', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-09-11T00:00:00Z'));
    const url = buildDashUrl({ ...read('tab=crew'), tv: true });
    expect(read(url.split('?')[1])).toMatchObject({ tab: 'crew', tv: true });
  });
  it('starts the cycle on that tab, or the first granted one', () => {
    const tabs = [{ key: 'jobs' }, { key: 'incentives' }, { key: 'crew' }] as const;
    expect(tvStartIndex(tabs, 'crew')).toBe(2);
    expect(tvStartIndex(tabs, 'cce')).toBe(0);
  });
});
