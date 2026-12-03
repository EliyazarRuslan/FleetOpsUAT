import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ getPool: vi.fn(), loadDayVisits: vi.fn(), recordJobAction: vi.fn() }));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar', Int: 'Int', Decimal: () => 'Decimal' },
}));
vi.mock('./visitDay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./visitDay')>()),
  loadDayVisits: m.loadDayVisits,
}));
vi.mock('@/server/detailing/jobActions', () => ({ recordJobAction: m.recordJobAction }));

import { __resetSameTripCache } from '@/server/sameTrip/schema';
import { recordFailedVisit, newFailureEntries } from './failedVisitClaim';

// 08:10 SGT on 2026-09-29.
const EARLY = '2026-09-29T00:10:00.000Z';
const FAILED_AT = '2026-09-29T00:40:00.000Z';

interface Sent { q: string; inputs: Record<string, unknown> }
function pool(answers: (q: string) => unknown[]) {
  const sent: Sent[] = [];
  return {
    sent,
    request: () => {
      const inputs: Record<string, unknown> = {};
      const c: Record<string, unknown> = {};
      c.input = (n: string, _t: unknown, v: unknown) => { inputs[n] = v; return c; };
      c.query = async (q: string) => { sent.push({ q, inputs }); return { recordset: answers(q), rowsAffected: [1] }; };
      return c;
    },
  };
}

const visitsBefore = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ jobId: `J${i}`, seq: 1, at: `2026-09-29T0${i}:00:00.000Z`, outcome: 'COMPLETED', startedAt: null }));

const ARGS = {
  jobId: 'job-9', seq: 2, ccrEmail: 'ravi@goldbellcorp.com', ccrName: 'Ravi Kumar', startedAt: EARLY,
  failedAt: FAILED_AT, failedBy: 'Ravi Kumar (CCR)', reason: 'Customer cancelled',
};
const RATES = [{ key_name: 'per_detail', amount_sgd: 2 }, { key_name: 'major_tier_1', amount_sgd: 12 }];
const baseAnswers = (extra: (q: string) => unknown[] | undefined = () => undefined) => (q: string) =>
  extra(q) ?? (/FROM mobile_users/.test(q) ? [{ id: 'mu-1', email: ARGS.ccrEmail }]
    : /FROM fc_runner_rates/.test(q) ? RATES
    : /FROM fc_detailing_jobs/.test(q) ? [{ vehicle_number: 'SMN9370U' }] : []);
const reportInsert = (p: ReturnType<typeof pool>) => p.sent.find((s) => /INSERT INTO detailing_reports/.test(s.q));

beforeEach(() => {
  vi.clearAllMocks();
  m.recordJobAction.mockResolvedValue(undefined);
});

describe('recordFailedVisit', () => {
  it('files a $2 FAILED pay row for any failed visit, with who/why', async () => {
    const p = pool(baseAnswers());
    m.getPool.mockResolvedValue(p);
    m.loadDayVisits.mockResolvedValue(visitsBefore(1));

    expect(await recordFailedVisit(ARGS)).toBe('PAID');
    const row = reportInsert(p);
    expect(row?.inputs).toMatchObject({
      job: 'job-9', user: 'mu-1', veh: 'SMN9370U', day: '2026-09-29', major: null, total: 2,
      by: 'Ravi Kumar (CCR)', reason: 'Customer cancelled',
    });
    expect(row?.q).toMatch(/failed_at/);
    expect(p.sent.some((s) => /fc_runner_submissions/.test(s.q))).toBe(false);
  });

  it('adds the $12 onto the row and a PENDING claim when the failed visit qualifies', async () => {
    const p = pool(baseAnswers());
    m.getPool.mockResolvedValue(p);
    m.loadDayVisits.mockResolvedValue([...visitsBefore(4), { jobId: 'job-9', seq: 2, at: FAILED_AT, outcome: 'FAILED', startedAt: EARLY }]);

    expect(await recordFailedVisit(ARGS)).toBe('PAID_WITH_CLAIM');
    expect(reportInsert(p)?.inputs).toMatchObject({ major: '12', total: 12 });
    const claim = p.sent.find((s) => /INSERT INTO fc_runner_submissions/.test(s.q));
    expect(claim?.inputs).toMatchObject({ job: 'job-9', user: 'mu-1', tier: 'TIER_1', amount: 12 });
    expect(m.recordJobAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'CLAIM_AUTO_FAILED' }));
  });

  it('adds the $12 to an existing PENDING claim without a tier', async () => {
    const p = pool(baseAnswers((q) => (/FROM fc_runner_submissions/.test(q) ? [{ id: 7, approval_status: 'PENDING', major_claim_tier: null }] : undefined)));
    m.getPool.mockResolvedValue(p);
    m.loadDayVisits.mockResolvedValue(visitsBefore(5));
    expect(await recordFailedVisit(ARGS)).toBe('PAID_WITH_CLAIM');
    expect(p.sent.find((s) => /UPDATE fc_runner_submissions/.test(s.q))?.inputs).toMatchObject({ id: 7, amount: 12 });
  });

  it('keeps the $2 but no $12 for a visit started in working hours', async () => {
    const p = pool(baseAnswers());
    m.getPool.mockResolvedValue(p);
    m.loadDayVisits.mockResolvedValue(visitsBefore(6));
    expect(await recordFailedVisit({ ...ARGS, startedAt: '2026-09-29T03:00:00.000Z' })).toBe('PAID');
    expect(reportInsert(p)?.inputs).toMatchObject({ major: null, total: 2 });
  });

  it('files nothing twice for the same failure', async () => {
    const p = pool(baseAnswers((q) => (/FROM detailing_reports/.test(q) ? [{ id: 'drfail_1' }] : undefined)));
    m.getPool.mockResolvedValue(p);
    expect(await recordFailedVisit(ARGS)).toBe('SKIPPED');
    expect(reportInsert(p)).toBeUndefined();
  });

  it('skips when the CCR has no mobile account', async () => {
    m.getPool.mockResolvedValue(pool(() => []));
    expect(await recordFailedVisit(ARGS)).toBe('SKIPPED');
  });
});

describe('Same Trip failed visit', () => {
  beforeEach(() => __resetSameTripCache());
  const tripAnswers = (tripId: string | null, column = true) => baseAnswers((q) =>
    /COL_LENGTH/.test(q) ? [{ ready: column ? 1 : 0 }] : /SELECT same_trip_id/.test(q) ? [{ same_trip_id: tripId }] : undefined);
  const leader = { jobId: 'job-A', seq: 1, at: '2026-09-29T00:20:00.000Z', outcome: 'COMPLETED', startedAt: null, early: false, tripId: 'trip_1', sameTrip: false, runId: 'job-A:1' };

  it('files a $0 / 0-detail row for an unrecorded failed follower, with no $12 even as the 5th visit', async () => {
    const p = pool(tripAnswers('trip_1'));
    m.getPool.mockResolvedValue(p);
    m.loadDayVisits.mockResolvedValue([...visitsBefore(3), leader]);
    expect(await recordFailedVisit(ARGS)).toBe('PAID');
    expect(reportInsert(p)?.inputs).toMatchObject({ details: 0, total: 0, major: null });
    expect(p.sent.some((s) => /fc_runner_submissions/.test(s.q))).toBe(false);
  });

  it('a failed LEAD of a linked trip still pays $2 once', async () => {
    const p = pool(tripAnswers('trip_1'));
    m.getPool.mockResolvedValue(p);
    m.loadDayVisits.mockResolvedValue([]);
    expect(await recordFailedVisit(ARGS)).toBe('PAID');
    expect(reportInsert(p)?.inputs).toMatchObject({ details: 1, total: 2 });
  });

  it('a recorded failed follower is also $0', async () => {
    const p = pool(tripAnswers('trip_1'));
    m.getPool.mockResolvedValue(p);
    m.loadDayVisits.mockResolvedValue([leader, { ...leader, jobId: 'job-9', seq: 2, outcome: 'FAILED', at: FAILED_AT, sameTrip: true }]);
    await recordFailedVisit(ARGS);
    expect(reportInsert(p)?.inputs).toMatchObject({ details: 0, total: 0 });
  });

  it('passes the failure instant so a pair\'s second same-day failure is judged on its own', async () => {
    const p = pool(tripAnswers('trip_1'));
    m.getPool.mockResolvedValue(p);
    const first = { ...leader, jobId: 'job-9', seq: 2, outcome: 'FAILED', at: '2026-09-29T00:35:00.000Z', sameTrip: true, runId: 'job-A:1' };
    const second = { ...leader, jobId: 'job-9', seq: 2, outcome: 'FAILED', at: FAILED_AT, sameTrip: false, runId: 'job-9:2:FAILED:x' };
    m.loadDayVisits.mockResolvedValue([leader, first, second]);
    await recordFailedVisit(ARGS);
    expect(reportInsert(p)?.inputs).toMatchObject({ details: 1, total: 2 });
  });

  it('a failed follower gets the "pays $0" History line (final review 4)', async () => {
    const p = pool(tripAnswers('trip_1'));
    m.getPool.mockResolvedValue(p);
    m.loadDayVisits.mockResolvedValue([leader]);
    expect(await recordFailedVisit(ARGS)).toBe('PAID');
    expect(m.recordJobAction).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'job-9', action: 'CLAIM_TIER_ADJUSTED', actorEmail: ARGS.ccrEmail, actorName: 'Ravi Kumar',
      reason: expect.stringContaining('Same trip'),
    }));
  });

  it('a failed lead writes no same-trip History line', async () => {
    const p = pool(tripAnswers('trip_1'));
    m.getPool.mockResolvedValue(p);
    m.loadDayVisits.mockResolvedValue([]);
    await recordFailedVisit(ARGS);
    expect(m.recordJobAction).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'CLAIM_TIER_ADJUSTED' }));
  });

  it('a linked failure is judged on the failure\'s own SGT day, not today (final review 3)', async () => {
    const p = pool(tripAnswers('trip_1'));
    m.getPool.mockResolvedValue(p);
    m.loadDayVisits.mockResolvedValue([]);
    // 23:30 SGT on 2026-09-28 — a planner tick replayed the next day.
    await recordFailedVisit({ ...ARGS, failedAt: '2026-09-28T15:30:00.000Z' });
    expect(m.loadDayVisits).toHaveBeenCalledWith(expect.anything(), { email: ARGS.ccrEmail, name: 'Ravi Kumar' }, '2026-09-28');
  });

  it('an unlinked failure keeps the pre-feature day lookup (no day argument)', async () => {
    const p = pool(tripAnswers(null));
    m.getPool.mockResolvedValue(p);
    m.loadDayVisits.mockResolvedValue([]);
    await recordFailedVisit({ ...ARGS, failedAt: '2026-09-28T15:30:00.000Z' });
    expect(m.loadDayVisits.mock.calls[0]).toHaveLength(2);
    expect(m.recordJobAction).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'CLAIM_TIER_ADJUSTED' }));
  });

  it('column absent: unchanged $2 even with a leader visit around', async () => {
    const p = pool(tripAnswers('trip_1', false));
    m.getPool.mockResolvedValue(p);
    m.loadDayVisits.mockResolvedValue([leader]);
    await recordFailedVisit(ARGS);
    expect(reportInsert(p)?.inputs).toMatchObject({ details: 1, total: 2 });
  });
});

describe('newFailureEntries', () => {
  const f = (at: string) => ({ ccr: 'Ravi', ccrEmail: 'ravi@x.com', at });
  it('returns failures added by this save, matched by visit seq', () => {
    const before = [{ seq: 1, workshop: 'W', scope: 'S', failures: [f('2026-09-28T01:00:00Z')] }, { seq: 2, workshop: 'W', scope: 'S' }];
    const after = [
      { seq: 1, workshop: 'W', scope: 'S', failures: [f('2026-09-28T01:00:00Z'), f('2026-09-29T01:00:00Z')] },
      { seq: 2, workshop: 'W', scope: 'S', unsuccessful: true, failures: [f('2026-09-29T02:00:00Z')] },
    ];
    expect(newFailureEntries(before, after).map((e) => [e.seq, e.failure.at])).toEqual([
      [1, '2026-09-29T01:00:00Z'],
      [2, '2026-09-29T02:00:00Z'],
    ]);
  });
  it('returns nothing when failures are unchanged', () => {
    const pairs = [{ seq: 1, workshop: 'W', scope: 'S', failures: [f('2026-09-28T01:00:00Z')] }];
    expect(newFailureEntries(pairs, pairs)).toEqual([]);
  });
});
