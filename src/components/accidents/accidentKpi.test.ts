import { describe, expect, it } from 'vitest';
import { filterByKpi, isAccidentKpi } from './accidentKpi';
import type { AccidentRow } from './types';

const row = (over: Partial<AccidentRow>): AccidentRow =>
  ({ id: over.id ?? 'x', vehicleNo: 'SBA1A', section: 'Active Backlog', dateInWs: null, dateReturn: null, isOverdue: false, ...over }) as AccidentRow;

const rows = [
  row({ id: 'a', isOverdue: true }),
  row({ id: 'b', dateInWs: '2026-10-01' }),
  row({ id: 'c', dateInWs: '2026-10-01', dateReturn: '2026-10-05' }),
  row({ id: 'd', section: 'AETOS (PENDING FOR ARRANGEMENT)' }),
  row({ id: 'e', section: 'PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771' }),
  row({ id: 'f', section: 'CERTIS (PENDING FOR ARRANGEMENT)' }),
];
const ids = (list: AccidentRow[]) => list.map((r) => r.id);

describe('filterByKpi', () => {
  it('returns every row with no KPI selected', () => {
    expect(filterByKpi(rows, '')).toHaveLength(rows.length);
  });
  it('overdue keeps only overdue rows', () => {
    expect(ids(filterByKpi(rows, 'overdue'))).toEqual(['a']);
  });
  it('in workshop = in workshop and not yet returned (server in_ws rule)', () => {
    expect(ids(filterByKpi(rows, 'in-workshop'))).toEqual(['b']);
  });
  it('pending arrangement = the three pending sections', () => {
    expect(ids(filterByKpi(rows, 'pending-arrangement'))).toEqual(['d', 'e', 'f']);
  });
});

describe('isAccidentKpi', () => {
  it('accepts known keys only', () => {
    expect(isAccidentKpi('overdue')).toBe(true);
    expect(isAccidentKpi('nope')).toBe(false);
  });
});
