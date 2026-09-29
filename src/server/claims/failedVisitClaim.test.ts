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
    expect(reportInsert(p)?.inputs).toMatchObject({ major: '12', total: 14 });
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
