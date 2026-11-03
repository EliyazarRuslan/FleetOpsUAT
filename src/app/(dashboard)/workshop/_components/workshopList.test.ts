import { describe, expect, it } from 'vitest';
import { buildWorkshopView, pageGroups, sortByDurationDesc, statusCounts, statusFilterOptions, filterByStatus } from './workshopList';
import type { WorkshopJob } from './workshopJobs';

const NOW = Date.parse('2026-10-12T00:00:00Z');
const job = (id: string, over: Partial<WorkshopJob> = {}): WorkshopJob => ({
  id, vehicleId: id, workshopName: 'A', workOrderNumber: null, repairType: 'SERVICING', status: 'ONGOING',
  mileageIn: null, quotationAmount: null, quotationStatus: null, estimatedReadyAt: null, nextWorkshopJob: null,
  checkedInAt: '2026-10-10T00:00:00Z', completedAt: null, notes: null, daysInWorkshop: 0,
  vehicle: { vehicleNumber: id.toUpperCase(), model: 'M', vehicleType: null, cceOwner: null }, createdBy: null, ...over,
});

describe('sortByDurationDesc', () => {
  it('puts the longest stay first, using completion time for finished jobs', () => {
    const jobs = [
      job('a', { checkedInAt: '2026-10-11T00:00:00Z' }), // 1 day
      job('b', { checkedInAt: '2026-09-01T00:00:00Z', completedAt: '2026-09-03T00:00:00Z' }), // 2 days
      job('c', { checkedInAt: '2026-10-01T00:00:00Z' }), // 11 days
    ];
    expect(sortByDurationDesc(jobs, NOW).map((j) => j.id)).toEqual(['c', 'b', 'a']);
  });
  it('does not mutate its input', () => {
    const jobs = [job('a', { checkedInAt: '2026-10-11T00:00:00Z' }), job('b', { checkedInAt: '2026-10-01T00:00:00Z' })];
    sortByDurationDesc(jobs, NOW);
    expect(jobs.map((j) => j.id)).toEqual(['a', 'b']);
  });
});

describe('status filter', () => {
  const jobs = [job('a', { status: 'ONGOING' }), job('b', { status: 'ONGOING' }), job('c', { status: 'CHECK_IN' })];
  it('counts jobs per status', () => {
    expect(statusCounts(jobs)).toEqual({ ONGOING: 2, CHECK_IN: 1 });
  });
  it('offers only statuses that have jobs, in workflow order, with counts', () => {
    expect(statusFilterOptions(statusCounts(jobs), '')).toEqual([
      { label: 'All statuses', value: '', count: 3 },
      { label: 'Check in', value: 'CHECK_IN', count: 1 },
      { label: 'Ongoing', value: 'ONGOING', count: 2 },
    ]);
  });
  it('keeps the selected status listed even when no job has it any more', () => {
    const values = statusFilterOptions(statusCounts(jobs), 'PENDING').map((o) => [o.value, o.count]);
    expect(values).toContainEqual(['PENDING', 0]);
  });
  it('filters by status, or passes everything through when none is chosen', () => {
    expect(filterByStatus(jobs, 'ONGOING').map((j) => j.id)).toEqual(['a', 'b']);
    expect(filterByStatus(jobs, '')).toBe(jobs);
  });
});

describe('pageGroups', () => {
  const groups = [
    { key: 'A', label: 'A', items: [job('a1'), job('a2'), job('a3')] },
    { key: 'B', label: 'B', items: [job('b1'), job('b2')] },
  ];
  it('slices across groups and keeps each group total for the band count', () => {
    expect(pageGroups(groups, 1, 2)).toEqual([{ key: 'A', label: 'A', items: [groups[0].items[0], groups[0].items[1]], total: 3 }]);
    const p2 = pageGroups(groups, 2, 2);
    expect(p2.map((g) => [g.key, g.items.map((j) => j.id), g.total])).toEqual([['A', ['a3'], 3], ['B', ['b1'], 2]]);
  });
  it('returns nothing past the last page', () => {
    expect(pageGroups(groups, 4, 2)).toEqual([]);
  });
});

describe('buildWorkshopView', () => {
  const jobs = [
    job('a', { workshopName: 'Zeta', checkedInAt: '2026-10-11T00:00:00Z' }),
    job('b', { workshopName: 'Alpha', checkedInAt: '2026-10-01T00:00:00Z', status: 'PENDING' }),
    job('c', { workshopName: 'Zeta', checkedInAt: '2026-09-01T00:00:00Z' }),
  ];
  it('sorts longest first, groups every result and pages after grouping', () => {
    const view = buildWorkshopView(jobs, { status: '', groupBy: 'workshop', page: 1, pageSize: 2, now: NOW });
    expect(view.filteredCount).toBe(3);
    expect(view.pageCount).toBe(2);
    expect(view.groups.map((g) => [g.key, g.items.map((j) => j.id), g.total])).toEqual([['Alpha', ['b'], 1], ['Zeta', ['c'], 2]]);
  });
  it('clamps a page past the end to the last page', () => {
    const view = buildWorkshopView(jobs, { status: 'PENDING', groupBy: '', page: 5, pageSize: 2, now: NOW });
    expect(view.page).toBe(1);
    expect(view.groups[0].items.map((j) => j.id)).toEqual(['b']);
    expect(view.statusOptions.find((o) => o.value === 'ONGOING')?.count).toBe(2);
  });
});
