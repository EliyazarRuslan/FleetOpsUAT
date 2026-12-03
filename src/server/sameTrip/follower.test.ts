import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ loadDayVisits: vi.fn(), recordJobAction: vi.fn() }));
vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar' } }));
vi.mock('@/server/detailing/jobActions', () => ({ recordJobAction: m.recordJobAction }));
vi.mock('@/server/claims/visitDay', async (orig) => ({
  ...(await orig<typeof import('@/server/claims/visitDay')>()),
  loadDayVisits: m.loadDayVisits,
}));

import { __resetSameTripCache } from './schema';
import { collectDayVisits } from '@/server/claims/visitDay';
import { isReportVisitFollower, isSameTripFollower, loadJobTripId, recordSameTripZeroPay } from './follower';

function pool(opts: { column: boolean; tripId: string | null }) {
  const queries: string[] = [];
  return {
    queries,
    request: () => ({
      input() { return this; },
      query: async (q: string) => {
        queries.push(q);
        if (/COL_LENGTH/.test(q)) return { recordset: [{ ready: opts.column ? 1 : 0 }] };
        return { recordset: [{ same_trip_id: opts.tripId }] };
      },
    }),
  } as unknown as Parameters<typeof isSameTripFollower>[0] & { queries: string[] };
}

const WHO = { email: 'c@gb.com', name: 'C' };
const visit = (jobId: string, at: string, tripId: string | null) => ({
  jobId, seq: 1, at, outcome: 'COMPLETED', startedAt: null, early: false, tripId, sameTrip: false, runId: tripId ? `${jobId}:1` : null,
});
const ARGS = { jobId: 'B', who: WHO, seq: 1, startedAt: null, outcome: 'COMPLETED' as const };

beforeEach(() => {
  vi.clearAllMocks();
  __resetSameTripCache();
  m.recordJobAction.mockResolvedValue(undefined);
});

describe('isSameTripFollower', () => {
  it('is false without loading any visits when the column is absent', async () => {
    const p = pool({ column: false, tripId: 'trip_1' });
    expect(await isSameTripFollower(p, ARGS)).toBe(false);
    expect(m.loadDayVisits).not.toHaveBeenCalled();
    expect(p.queries).toHaveLength(1);
  });

  it('is false without loading visits for an unlinked job', async () => {
    const p = pool({ column: true, tripId: null });
    expect(await isSameTripFollower(p, ARGS)).toBe(false);
    expect(m.loadDayVisits).not.toHaveBeenCalled();
  });

  it('is true for a later visit of another job in the trip', async () => {
    m.loadDayVisits.mockResolvedValue([visit('A', '2026-12-03T02:00:00.000Z', 'trip_1')]);
    expect(await isSameTripFollower(pool({ column: true, tripId: 'trip_1' }), ARGS)).toBe(true);
  });

  it('is false for the first visit of the trip (the leader)', async () => {
    m.loadDayVisits.mockResolvedValue([]);
    expect(await isSameTripFollower(pool({ column: true, tripId: 'trip_1' }), ARGS)).toBe(false);
  });

  it('passes the day through to loadDayVisits', async () => {
    m.loadDayVisits.mockResolvedValue([]);
    await isSameTripFollower(pool({ column: true, tripId: 'trip_1' }), { ...ARGS, dayIso: '2026-12-02' });
    expect(m.loadDayVisits).toHaveBeenCalledWith(expect.anything(), WHO, '2026-12-02');
  });
});

describe('loadJobTripId', () => {
  it('trims and returns the id', async () => {
    expect(await loadJobTripId(pool({ column: true, tripId: ' trip_1 ' }), 'A')).toBe('trip_1');
  });
});

describe('recordSameTripZeroPay', () => {
  it('writes a CLAIM_TIER_ADJUSTED history line', () => {
    recordSameTripZeroPay({ jobId: 'B', actorEmail: 'c@gb.com', actorName: 'C' });
    expect(m.recordJobAction).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'B', action: 'CLAIM_TIER_ADJUSTED' }));
  });
});

describe('error handling', () => {
  it('a DB error in the follower check pays normally (false) and logs', async () => {
    m.loadDayVisits.mockRejectedValue(new Error('boom'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await isSameTripFollower(pool({ column: true, tripId: 'trip_1' }), ARGS)).toBe(false);
    expect(err).toHaveBeenCalled();
  });
});

describe('isReportVisitFollower (visit-own day)', () => {
  const scopes = (over: object) => JSON.stringify([{ workshop: 'W', scope: 'S', seq: 2, ccrEmail: 'c@gb.com', completed: true, ...over }]);
  const poolWith = (workshop_scopes: string, tripId: string | null = 'trip_1') => ({
    request: () => ({
      input() { return this; },
      query: async (q: string) => /COL_LENGTH/.test(q)
        ? { recordset: [{ ready: 1 }] }
        : { recordset: [{ workshop_scopes, same_trip_id: tripId }] },
    }),
  }) as unknown as Parameters<typeof isReportVisitFollower>[0];

  it('evaluates a late report on the day the visit was completed, not today', async () => {
    m.loadDayVisits.mockResolvedValue([visit('A', '2026-12-02T02:00:00.000Z', 'trip_1')]);
    const done = '2026-12-02T09:50:00.000Z';
    const ok = await isReportVisitFollower(poolWith(scopes({ completedAt: done })), { jobId: 'B', who: WHO, visitSeq: 2 });
    expect(ok).toBe(true);
    expect(m.loadDayVisits).toHaveBeenCalledWith(expect.anything(), WHO, '2026-12-02');
  });

  it('resolves the current pair when the report has no visitSeq', async () => {
    m.loadDayVisits.mockResolvedValue([visit('A', '2026-12-02T02:00:00.000Z', 'trip_1'), { ...visit('B', '2026-12-02T09:50:00.000Z', 'trip_1'), seq: 2, sameTrip: true }]);
    const ok = await isReportVisitFollower(poolWith(scopes({ completedAt: '2026-12-02T09:50:00.000Z' })), { jobId: 'B', who: WHO, visitSeq: null });
    expect(ok).toBe(true);
  });

  it('unlinked job: false, no visit load; DB error: false', async () => {
    expect(await isReportVisitFollower(poolWith(scopes({}), null), { jobId: 'B', who: WHO, visitSeq: 2 })).toBe(false);
    expect(m.loadDayVisits).not.toHaveBeenCalled();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = { request: () => { throw new Error('down'); } } as unknown as Parameters<typeof isReportVisitFollower>[0];
    expect(await isReportVisitFollower(bad, { jobId: 'B', who: WHO, visitSeq: 2 })).toBe(false);
  });
});

describe('a visit joins its trip from the moment it is paid (final I-1)', () => {
  const DAY = '2026-12-03';
  const at = (hhmm: string) => `${DAY}T${String(Number(hhmm.slice(0, 2)) - 8).padStart(2, '0')}:${hhmm.slice(3)}:00.000Z`;
  const pairJson = (over: object) => JSON.stringify([{ workshop: 'W', scope: 'S', seq: 1, ccrEmail: WHO.email, ...over }]);
  const row = (id: string, over: object, trip: string | null = 'trip_1') => ({ id, workshop_scopes: pairJson(over), same_trip_id: trip });
  const returnedX = row('X', { collectedAt: at('09:30'), returnedAt: at('10:00'), incentiveClaimedAt: at('10:00') });
  const jobPool = (r: { workshop_scopes: string; same_trip_id: string | null }) => ({
    request: () => ({
      input() { return this; },
      query: async (q: string) => /COL_LENGTH/.test(q) ? { recordset: [{ ready: 1 }] } : { recordset: [r] },
    }),
  }) as unknown as Parameters<typeof isReportVisitFollower>[0];

  it('Return on the actual car 10:00, interim Completed Job 10:15 → the interim pays $0', async () => {
    // The Return press auto-claim is judged first: X leads.
    m.loadDayVisits.mockResolvedValue(collectDayVisits([returnedX], WHO, DAY));
    const xLeads = await isSameTripFollower(pool({ column: true, tripId: 'trip_1' }), { ...ARGS, jobId: 'X' });
    expect(xLeads).toBe(false);
    // 10:15: the interim job Y is completed (Completed Job stamps completedAt + incentiveClaimedAt, then auto-claims).
    const y = row('Y', { completed: true, completedAt: at('10:15'), incentiveClaimedAt: at('10:15') });
    m.loadDayVisits.mockResolvedValue(collectDayVisits([returnedX, y], WHO, DAY));
    expect(await isSameTripFollower(pool({ column: true, tripId: 'trip_1' }), { ...ARGS, jobId: 'Y' })).toBe(true);
  });

  it('Return then form: a report filed before Completed Job is judged at the Return instant', async () => {
    m.loadDayVisits.mockResolvedValue(collectDayVisits([returnedX], WHO, DAY));
    // The form for X itself: X is the recorded leader → pays.
    expect(await isReportVisitFollower(jobPool(returnedX), { jobId: 'X', who: WHO, visitSeq: 1 })).toBe(false);
    expect(m.loadDayVisits).toHaveBeenLastCalledWith(expect.anything(), WHO, DAY);
    // The form for the interim job Y (not completed, not paid yet) → follows.
    const y = row('Y', { collectedAt: at('10:05') });
    expect(await isReportVisitFollower(jobPool(y), { jobId: 'Y', who: WHO, visitSeq: 1 })).toBe(true);
  });

  it('a Return paid yesterday is judged on yesterday', async () => {
    m.loadDayVisits.mockResolvedValue([]);
    const late = row('X', { collectedAt: '2026-12-02T01:00:00.000Z', returnedAt: '2026-12-02T09:00:00.000Z', incentiveClaimedAt: '2026-12-02T09:00:00.000Z' });
    await isReportVisitFollower(jobPool(late), { jobId: 'X', who: WHO, visitSeq: 1 });
    expect(m.loadDayVisits).toHaveBeenCalledWith(expect.anything(), WHO, '2026-12-02');
  });

  it('unlinked Return is unchanged: no follower check at all', async () => {
    const p = pool({ column: true, tripId: null });
    expect(await isSameTripFollower(p, { ...ARGS, jobId: 'X' })).toBe(false);
    expect(await isReportVisitFollower(jobPool({ ...returnedX, same_trip_id: null }), { jobId: 'X', who: WHO, visitSeq: 1 })).toBe(false);
    expect(m.loadDayVisits).not.toHaveBeenCalled();
  });
});
