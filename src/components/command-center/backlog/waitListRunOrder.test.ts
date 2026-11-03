import { describe, expect, it } from 'vitest';
import { sortWaitJobs, waitListPage, type WaitJob } from './useWaitListTriage';
import { waitListBlockers } from './useWaitListRunOrder';

const w = (id: string, days: number, laneRank: number | null = null, bucket: WaitJob['bucket'] = null): WaitJob => ({
  id, vehicleNumber: id, company: id, jobScope: null, status: 'PENDING', jobPic: null, replacementVehicle: null, days, bucket, laneRank,
});

describe('sortWaitJobs', () => {
  it('run order = ranked first, then oldest first (today’s default)', () => {
    const jobs = [w('new', 0), w('old', 9), w('mid', 3, 1)];
    expect(sortWaitJobs(jobs, 'run').map((j) => j.id)).toEqual(['mid', 'old', 'new']);
    expect(sortWaitJobs(jobs, 'oldest').map((j) => j.id)).toEqual(['old', 'mid', 'new']);
    expect(jobs.map((j) => j.id)).toEqual(['new', 'old', 'mid']);
  });
});

describe('waitListPage', () => {
  const jobs = [w('a', 9, null, 'critical'), w('b', 1, null, 'fresh')];
  it('pins the Critical group for the triage sorts only', () => {
    expect(waitListPage(jobs, 0, 'all', 'oldest').critical.map((j) => j.id)).toEqual(['a']);
    const run = waitListPage(jobs, 0, 'all', 'run');
    expect(run.critical).toEqual([]);
    expect(run.rest.map((j) => j.id)).toEqual(['a', 'b']);
  });
});

describe('waitListBlockers', () => {
  const t = { sort: 'run' as const, ageFilter: 'all' as const, search: '' };
  it('names whatever makes the list partial or re-sorted', () => {
    expect(waitListBlockers(t).filter(Boolean)).toEqual([]);
    expect(waitListBlockers({ ...t, sort: 'company' }).find(Boolean)).toBe('Sort by Run order to reorder');
    expect(waitListBlockers({ ...t, ageFilter: 'stale' }).find(Boolean)).toBe('Clear the age filter to reorder');
    expect(waitListBlockers({ ...t, search: 'acme' }).find(Boolean)).toBe('Clear the search to reorder');
    expect(waitListBlockers(t, { date: 'd', boardFiltered: true, picFiltered: true }).find(Boolean)).toBe('Clear the Job PIC filter to reorder');
  });
});
