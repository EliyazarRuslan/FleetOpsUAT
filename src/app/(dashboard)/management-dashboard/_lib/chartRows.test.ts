import { describe, expect, it } from 'vitest';
import type { CompletionTrendPoint, JobsBucket } from '@/lib/managementDashboard/types';
import { completionPoints } from './crew.helpers';
import { overviewRows } from './dailyJobs.helpers';

const bucket = (over: Partial<JobsBucket>): JobsBucket => ({
  key: 'k', label: '1 Oct', created: 0, createdDetailing: 0, createdRecovery: 0, completed: 0, cancelled: 0, failed: 0, open: 0,
  completionPct: 0, failedPct: 0, cancelledPct: 0, ...over,
} as JobsBucket);

describe('overviewRows', () => {
  it('nulls every rate when nothing was created', () => {
    const [row] = overviewRows([bucket({ created: 0 })]);
    expect([row.completionPct, row.failedPct, row.cancelledPct]).toEqual([null, null, null]);
  });
  it('nulls the completion rate when every job was cancelled (no denominator)', () => {
    const [row] = overviewRows([bucket({ created: 2, cancelled: 2, cancelledPct: 100 })]);
    expect(row.completionPct).toBeNull();
    expect(row.cancelledPct).toBe(100);
  });
  it('keeps real rates', () => {
    const [row] = overviewRows([bucket({ created: 4, completed: 2, completionPct: 50 })]);
    expect(row.completionPct).toBe(50);
  });
});

describe('completionPoints', () => {
  const point = (completed: number, assigned: number): CompletionTrendPoint => ({ key: 'k', label: 'W1', completed, assigned, completionPct: assigned ? (completed / assigned) * 100 : 0 });
  it('is null when nobody was assigned work, not 0 %', () => {
    expect(completionPoints([point(0, 0)])[0].count).toBeNull();
  });
  it('rounds to one decimal otherwise', () => {
    expect(completionPoints([point(1, 3)])[0].count).toBe(33.3);
  });
});
