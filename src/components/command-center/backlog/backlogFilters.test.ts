import { describe, expect, it } from 'vitest';
import { filterCancelled, matchesPic } from './backlogFilters';

describe('matchesPic', () => {
  it('passes everything when no PIC is picked', () => {
    expect(matchesPic(null, '')).toBe(true);
    expect(matchesPic('Ann', '  ')).toBe(true);
  });

  it('matches the board rule: case-insensitive contains', () => {
    expect(matchesPic('Ann Lee', 'ann')).toBe(true);
    expect(matchesPic('Ann Lee', 'Bob')).toBe(false);
    expect(matchesPic(null, 'Ann')).toBe(false);
  });
});

const job = (over: Record<string, unknown>) => ({
  id: 'x', vehicleNumber: 'SNC1234A', company: 'Acme', jobScope: 'Polish', remarks: null,
  cancelledReason: null, cancelledBy: 'bob@x.com', cancelledByName: 'Bob Tan', cancelledAt: '2026-10-05T03:00:00Z',
  ...over,
});

describe('filterCancelled', () => {
  const jobs = [
    job({ id: 'a' }),
    job({ id: 'b', vehicleNumber: 'SGX9F', company: 'Beta', cancelledByName: 'Ann Lee', cancelledReason: 'Customer no show', cancelledAt: '2026-10-09T02:00:00Z' }),
    job({ id: 'c', vehicleNumber: 'SNA1C', cancelledAt: null }),
  ];
  const ids = (f: Parameters<typeof filterCancelled>[1]) => filterCancelled(jobs, f).map((j) => j.id);

  it('returns all rows with no filters', () => {
    expect(ids({ query: '', from: '', to: '' })).toEqual(['a', 'b', 'c']);
  });

  it('matches a plate typed with spaces and lower case', () => {
    expect(ids({ query: 'snc 1234 a', from: '', to: '' })).toEqual(['a']);
  });

  it('matches company, reason and canceller name', () => {
    expect(ids({ query: 'beta', from: '', to: '' })).toEqual(['b']);
    expect(ids({ query: 'no show', from: '', to: '' })).toEqual(['b']);
    expect(ids({ query: 'ann', from: '', to: '' })).toEqual(['b']);
  });

  it('filters by cancelled date range (SGT, inclusive); undated rows drop out once a date is set', () => {
    expect(ids({ query: '', from: '2026-10-06', to: '' })).toEqual(['b']);
    expect(ids({ query: '', from: '', to: '2026-10-05' })).toEqual(['a']);
    expect(ids({ query: '', from: '2026-10-05', to: '2026-10-09' })).toEqual(['a', 'b']);
  });
});
