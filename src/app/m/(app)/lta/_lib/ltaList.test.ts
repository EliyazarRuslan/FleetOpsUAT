import { describe, expect, it } from 'vitest';
import type { LtaInspection } from '@/app/(dashboard)/lta-inspections/_components/types';
import { dueFilterOptions, filterInspections, LTA_EMPTY, nextDue } from './ltaList';

const row = (id: string, daysLeft: number | null): LtaInspection =>
  ({ id, vehicleNumber: `SG${id}`, status: 'PENDING', daysLeft, svcDaysLeft: null, roadTaxExpiry: null, inspectionDueDate: null }) as unknown as LtaInspection;

const rows = [row('a', 20), row('b', -2), row('c', 3), row('d', null), row('e', 0)];

describe('LTA list', () => {
  it('splits overdue from due soon, soonest first', () => {
    expect(filterInspections(rows, 'overdue').map((r) => r.id)).toEqual(['b']);
    expect(filterInspections(rows, 'soon').map((r) => r.id)).toEqual(['e', 'c']);
    expect(filterInspections(rows, 'all').map((r) => r.id)).toEqual(['b', 'e', 'c', 'a', 'd']);
  });

  it('surfaces the next due work (not an overdue one)', () => {
    expect(nextDue(rows)?.id).toBe('e');
    expect(nextDue([row('x', -1)])).toBeNull();
  });

  it('counts each segment', () => {
    expect(dueFilterOptions(rows).map((o) => o.label)).toEqual(['Overdue · 1', 'Due soon · 2', 'All · 5']);
  });

  it('has a success state for no overdue inspections', () => {
    expect(LTA_EMPTY.overdue.title).toBe('No overdue inspections');
    expect(LTA_EMPTY.overdue.tone).toBe('success');
  });
});
