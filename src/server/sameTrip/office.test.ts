import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  loadTrip: vi.fn(), cands: vi.fn(), follower: vi.fn(), failedFollower: vi.fn(), amend: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'nv' } }));
vi.mock('./store', () => ({
  MAX_TRIP_JOBS: 4,
  loadTrip: m.loadTrip,
  linkCandidates: m.cands,
  SameTripError: class SameTripError extends Error {
    constructor(public code: string) { super(code); }
  },
}));
vi.mock('./follower', () => ({ isReportVisitFollower: m.follower, isSameTripFollower: m.failedFollower }));
vi.mock('@/server/detailing/amendReport', () => ({ amendDetailingReport: m.amend }));

import { assertJobExists, loadTripView, offerableCandidates, retroZeroFollowers } from './office';

function pool(handlers: Record<string, unknown[]>): never {
  return {
    request: () => {
      const r = {
        input: () => r,
        query: async (text: string) => {
          const key = Object.keys(handlers).find((k) => text.includes(k));
          if (!key) throw new Error(`unrouted: ${text.slice(0, 50)}`);
          return { recordset: handlers[key] };
        },
      };
      return r;
    },
  } as never;
}

const LINE = (over: Record<string, unknown>) => ({
  id: 'r1', job_id: 'J2', mobile_user_id: 'U1', visit_seq: 1, number_of_detail: 1, total_trip_allowance: 2,
  email: 'c@gb.com', full_name: 'Cee', approval_status: 'PENDING', failed_at: null, detail_date: null, ...over,
});
const actor = { userId: 1, email: 'cce@gb.com', fullName: 'Cce' };
const jobs = [{ jobId: 'J1', vehicleNumber: 'A' }, { jobId: 'J2', vehicleNumber: 'B' }];

describe('retroZeroFollowers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.amend.mockResolvedValue({});
  });

  it('amends a pending follower only; the lead is left alone', async () => {
    m.follower.mockImplementation(async (_p, a) => a.jobId === 'J2');
    const p = pool({ 'FROM detailing_reports': [LINE({ id: 'r0', job_id: 'J1' }), LINE({})], 'FROM fc_incentives': [] });
    const out = await retroZeroFollowers(p, jobs, actor);
    expect(out).toEqual({ amended: 1, needsManualAmend: [] });
    expect(m.amend).toHaveBeenCalledTimes(1);
    expect(m.amend).toHaveBeenCalledWith(expect.objectContaining({
      reportId: 'r1',
      actor: { kind: 'WEB', userId: 1, email: 'cce@gb.com', fullName: 'Cce' },
      patch: { numberOfDetail: 0, majorJobClaim: null },
      changeReason: 'Same trip — pays once',
    }));
  });

  it('amends when no claim exists (absent approval status)', async () => {
    m.follower.mockResolvedValue(true);
    const p = pool({ 'FROM detailing_reports': [LINE({ approval_status: null })] });
    expect((await retroZeroFollowers(p, jobs, actor)).amended).toBe(1);
  });

  it('returns approved / paid followers in needsManualAmend without amending', async () => {
    m.follower.mockResolvedValue(true);
    const p = pool({ 'FROM detailing_reports': [LINE({ approval_status: 'APPROVED' }), LINE({ id: 'r3', approval_status: 'PAID', total_trip_allowance: 12 })] });
    const out = await retroZeroFollowers(p, jobs, actor);
    expect(m.amend).not.toHaveBeenCalled();
    expect(out.needsManualAmend).toEqual([
      { jobId: 'J2', vehicleNumber: 'B', ccr: 'Cee', amount: 2, kind: 'CLAIM_APPROVED' },
      { jobId: 'J2', vehicleNumber: 'B', ccr: 'Cee', amount: 12, kind: 'CLAIM_APPROVED' },
    ]);
  });

  it('skips zero-pay rows and survives an amend failure', async () => {
    m.follower.mockResolvedValue(true);
    m.amend.mockRejectedValueOnce(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const p = pool({ 'FROM detailing_reports': [LINE({ total_trip_allowance: 0 }), LINE({ id: 'rA' }), LINE({ id: 'rB' })] });
    const out = await retroZeroFollowers(p, jobs, actor);
    expect(out.amended).toBe(1);
    expect(m.amend).toHaveBeenCalledTimes(2);
  });
});

describe('loadTripView', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns an empty trip when unlinked', async () => {
    m.loadTrip.mockResolvedValue(null);
    expect(await loadTripView(pool({ 'SELECT 1 AS ok': [{ ok: 1 }] }), 'J1', true)).toEqual({ tripId: null, canEdit: true, members: [] });
  });

  it('builds members with claim states', async () => {
    m.loadTrip.mockResolvedValue({
      tripId: 't1',
      jobs: [
        { id: 'J1', vehicleNumber: 'A', jobScope: 'Open Rental', status: 'COMPLETED', date: '2026-12-03', ccr: 'Cee' },
        { id: 'J2', vehicleNumber: 'B', jobScope: 'Close Rental', status: 'COMPLETED', date: '2026-12-03', ccr: 'Cee' },
        { id: 'J3', vehicleNumber: 'C', jobScope: null, status: 'PENDING', date: '2026-12-03', ccr: null },
      ],
    });
    m.follower.mockResolvedValue(true);
    const p = pool({
      'SELECT 1 AS ok': [{ ok: 1 }],
      'vehicle_model': [{ id: 'J1', vehicle_model: 'Camry', time_slot: 'AM' }],
      'FROM detailing_reports': [
        LINE({ job_id: 'J1', total_trip_allowance: 2, approval_status: 'PENDING' }),
        LINE({ id: 'r2', job_id: 'J2', total_trip_allowance: 0, number_of_detail: 0 }),
        LINE({ id: 'r4', job_id: 'J3', total_trip_allowance: 4, approval_status: 'APPROVED' }),
      ],
    });
    const v = await loadTripView(p, 'J1', false);
    expect(v.canEdit).toBe(false);
    expect(v.members.map((x) => [x.jobId, x.isSelf, x.model, x.timeSlot])).toEqual([
      ['J1', true, 'Camry', 'AM'], ['J2', false, null, null], ['J3', false, null, null],
    ]);
    expect(v.members[0].claims[0].state).toBe('NEEDS_MANUAL');
    expect(v.members[1].claims[0].state).toBe('SAME_TRIP_ZERO');
    expect(v.members[2].claims[0].state).toBe('APPROVED_NEEDS_AMEND');
  });

  it('labels a $0 line "same trip" only when it is a follower — a lead\'s own $0 line is PAYS', async () => {
    m.loadTrip.mockResolvedValue({ tripId: 't1', jobs: [
      { id: 'J1', vehicleNumber: 'A', jobScope: null, status: 'COMPLETED', date: null, ccr: 'Cee' },
      { id: 'J2', vehicleNumber: 'B', jobScope: null, status: 'COMPLETED', date: null, ccr: 'Cee' },
    ] });
    m.follower.mockImplementation(async (_p, a) => a.jobId === 'J2');
    const p = pool({
      'SELECT 1 AS ok': [{ ok: 1 }], vehicle_model: [],
      'FROM detailing_reports': [
        LINE({ id: 'r1', job_id: 'J1', total_trip_allowance: 0, number_of_detail: 0 }),
        LINE({ id: 'r2', job_id: 'J2', total_trip_allowance: 0, number_of_detail: 0 }),
      ],
    });
    const v = await loadTripView(p, 'J1', true);
    expect(v.members.map((x) => x.claims[0].state)).toEqual(['PAYS', 'SAME_TRIP_ZERO']);
  });

  it('gives a member without reports one NONE claim', async () => {
    m.loadTrip.mockResolvedValue({ tripId: 't1', jobs: [{ id: 'J1', vehicleNumber: 'A', jobScope: null, status: 'PENDING', date: null, ccr: null }] });
    const v = await loadTripView(pool({ 'SELECT 1 AS ok': [{ ok: 1 }], vehicle_model: [], 'FROM detailing_reports': [] }), 'J1', true);
    expect(v.members[0].claims).toEqual([expect.objectContaining({ state: 'NONE', amount: 0 })]);
  });
});

describe('offerableCandidates', () => {
  beforeEach(() => vi.clearAllMocks());
  const cand = (id: string, sameTripId: string | null) => ({ id, sameTripId });

  it('drops own-trip jobs and candidates whose merge would exceed the cap', async () => {
    m.loadTrip.mockResolvedValue({ tripId: 't1', jobs: [{ id: 'J1' }, { id: 'J2' }] });
    m.cands.mockResolvedValue([cand('J2', 't1'), cand('J3', null), cand('J4', 't4'), cand('J5', 't5')]);
    const p = pool({ 'SELECT 1 AS ok': [{ ok: 1 }], 'GROUP BY same_trip_id': [{ same_trip_id: 't4', n: 3 }, { same_trip_id: 't5', n: 2 }] });
    const out = await offerableCandidates(p, 'J1');
    expect(out.map((c) => c.id)).toEqual(['J3', 'J5']);
  });

  it('handles an unlinked job', async () => {
    m.loadTrip.mockResolvedValue(null);
    m.cands.mockResolvedValue([cand('J3', null)]);
    expect((await offerableCandidates(pool({ 'SELECT 1 AS ok': [{ ok: 1 }] }), 'J1')).map((c) => c.id)).toEqual(['J3']);
  });
});

describe('retro: manual kinds', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.amend.mockResolvedValue({});
  });

  it('lists a follower failed-visit pay row as FAILED_VISIT, judged as a failed visit on its own day', async () => {
    m.failedFollower.mockResolvedValue(true);
    const failedAt = new Date('2026-12-03T02:05:00Z');
    const p = pool({ 'FROM detailing_reports': [LINE({ id: 'rf', failed_at: failedAt })] });
    const out = await retroZeroFollowers(p, jobs, actor);
    expect(m.amend).not.toHaveBeenCalled();
    expect(out.needsManualAmend).toEqual([{ jobId: 'J2', vehicleNumber: 'B', ccr: 'Cee', amount: 2, kind: 'FAILED_VISIT' }]);
    expect(m.failedFollower).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      jobId: 'J2', outcome: 'FAILED', dayIso: '2026-12-03', at: failedAt.toISOString(),
    }));
  });

  it('a lead failed visit is left alone', async () => {
    m.failedFollower.mockResolvedValue(false);
    const p = pool({ 'FROM detailing_reports': [LINE({ failed_at: new Date('2026-12-03T02:00:00Z') })] });
    expect(await retroZeroFollowers(p, jobs, actor)).toEqual({ amended: 0, needsManualAmend: [] });
  });

  it('lists lines with no CCR email as NO_EMAIL', async () => {
    const p = pool({ 'FROM detailing_reports': [LINE({ email: null })] });
    const out = await retroZeroFollowers(p, jobs, actor);
    expect(out.needsManualAmend).toEqual([{ jobId: 'J2', vehicleNumber: 'B', ccr: 'Cee', amount: 2, kind: 'NO_EMAIL' }]);
    expect(m.follower).not.toHaveBeenCalled();
  });

  it('skips REJECTED claims', async () => {
    m.follower.mockResolvedValue(true);
    const p = pool({ 'FROM detailing_reports': [LINE({ approval_status: 'REJECTED' })] });
    expect(await retroZeroFollowers(p, jobs, actor)).toEqual({ amended: 0, needsManualAmend: [] });
    expect(m.amend).not.toHaveBeenCalled();
  });

  it('lists a PENDING incentive of a follower job as INCENTIVE', async () => {
    m.follower.mockResolvedValue(true);
    const p = pool({
      'FROM detailing_reports': [LINE({})],
      'FROM fc_incentives': [{ job_id: 'J2', amount: 5, driver_name: 'Cee' }],
    });
    const out = await retroZeroFollowers(p, jobs, actor);
    expect(out.amended).toBe(1);
    expect(out.needsManualAmend).toEqual([{ jobId: 'J2', vehicleNumber: 'B', ccr: 'Cee', amount: 5, kind: 'INCENTIVE' }]);
  });

  it('passes the row detail_date as fallbackDayIso', async () => {
    m.follower.mockResolvedValue(false);
    const p = pool({ 'FROM detailing_reports': [LINE({ detail_date: '2026-12-03' })] });
    await retroZeroFollowers(p, jobs, actor);
    expect(m.follower).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ fallbackDayIso: '2026-12-03' }));
  });

  it('flags error when an amend fails', async () => {
    m.follower.mockResolvedValue(true);
    m.amend.mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const out = await retroZeroFollowers(pool({ 'FROM detailing_reports': [LINE({})] }), jobs, actor);
    expect(out.error).toBe(true);
  });
});

describe('view states and job lookup', () => {
  beforeEach(() => vi.clearAllMocks());

  it('assertJobExists throws NOT_FOUND for an unknown job', async () => {
    await expect(assertJobExists(pool({ 'SELECT 1 AS ok': [] }), 'X')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('shows a failed follower row as NEEDS_MANUAL and hides REJECTED claims', async () => {
    m.loadTrip.mockResolvedValue({
      tripId: 't1',
      jobs: [{ id: 'J2', vehicleNumber: 'B', jobScope: null, status: 'FAILED', date: null, ccr: 'Cee' }],
    });
    m.failedFollower.mockResolvedValue(true);
    const p = pool({
      'SELECT 1 AS ok': [{ ok: 1 }],
      vehicle_model: [],
      'FROM detailing_reports': [
        LINE({ id: 'rf', failed_at: new Date('2026-12-03T02:05:00Z') }),
        LINE({ id: 'rr', approval_status: 'REJECTED' }),
      ],
    });
    const v = await loadTripView(p, 'J2', true);
    expect(v.members[0].claims).toHaveLength(1);
    expect(v.members[0].claims[0]).toMatchObject({ state: 'NEEDS_MANUAL', failed: true });
  });
});
