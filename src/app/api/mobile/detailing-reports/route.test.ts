import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getPool: vi.fn(),
  findFirst: vi.fn(),
  create: vi.fn(),
  updateMany: vi.fn(),
  getDetailingLock: vi.fn(),
  accrueIncentiveForJob: vi.fn(),
  recordGeocodedPing: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
  resolveVisitEligibility: vi.fn(),
  recordJobAction: vi.fn(),
  earlyJobPaysForReport: vi.fn(),
  releaseToVendor: vi.fn(),
  getLinkedWebAccount: vi.fn(),
  checkSubmitSignatures: vi.fn(),
}));

vi.mock('@/server/jobMarking/signatureCheck', () => ({ checkSubmitSignatures: m.checkSubmitSignatures }));

vi.mock('@/server/vendorPortal/release', () => ({ releaseToVendor: m.releaseToVendor }));
vi.mock('@/server/sessionAccount', () => ({ getLinkedWebAccount: m.getLinkedWebAccount }));

vi.mock('@/server/claims/visitEligibility', () => ({ resolveVisitEligibility: m.resolveVisitEligibility }));
vi.mock('@/server/claims/earlyJobReport', () => ({ earlyJobPaysForReport: m.earlyJobPaysForReport }));
vi.mock('@/server/detailing/jobActions', () => ({ recordJobAction: m.recordJobAction }));

vi.mock('@/lib/mobile-auth', () => ({
  getMobileUserFromRequest: m.getMobileUserFromRequest,
}));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  getReadPool: m.getPool,
  sql: {
    Transaction: class {
      constructor(public pool: { request: () => object }) {}
      begin = vi.fn();
      commit = m.commit;
      rollback = m.rollback;
    },
    Request: class {
      constructor(tx: { pool: { request: () => object } }) { return tx.pool.request(); }
    },
    NVarChar: Object.assign((n: number) => `NVarChar(${n})`, { MAX: 'MAX' }),
    VarChar: (n: number) => `VarChar(${n})`,
    Int: 'Int',
    Decimal: (p: number, s: number) => `Decimal(${p},${s})`,
    Bit: 'Bit',
  },
}));
vi.mock('@/server/mobile/detailingReportStore', () => ({
  findDetailingReport: (_executor: unknown, userId: string, clientId: string) => m.findFirst({ userId, clientId }),
  createDetailingReport: (_executor: unknown, input: unknown) => m.create(input),
  completeDetailingDispatch: () => m.updateMany(),
}));
vi.mock('@/server/mobile/completionLock', () => ({
  getDetailingLock: m.getDetailingLock,
}));
vi.mock('@/server/incentives', () => ({ accrueIncentiveForJob: m.accrueIncentiveForJob }));
vi.mock('@/server/geocode', () => ({ recordGeocodedPing: m.recordGeocodedPing }));
vi.mock('@/server/detailingPhotos', () => ({
  mergeDetailingJobPhotoUrls: vi.fn(),
  appendVisitPhotos: vi.fn(),
  mergeChecklistPhotos: vi.fn(),
}));

import { __resetVepColumnsCache } from '@/server/mobile/reportVepColumns';
import { __resetAmendmentColumnsCache } from '@/server/mobile/reportAmendmentColumns';
import { POST } from './route';

/** Pool that answers every SELECT with `rows` (empty recordset by default). */
function makePool(rows: Record<string, unknown>[] = []) {
  return {
    request: vi.fn(() => {
      const c: Record<string, unknown> = {};
      c.input = vi.fn(() => c);
      c.query = vi.fn(async (q: string) => ({ recordset: q.includes('sp_getapplock') ? [{ result: 0 }] : q.includes('COL_LENGTH') ? [{ ready: 1 }] : rows, rowsAffected: [1] }));
      return c;
    }),
  };
}

function reportReq(body: unknown) {
  return new NextRequest('http://localhost/api/mobile/detailing-reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const PAYLOAD = {
  clientReportId: 'crid-1',
  detailingJobId: 'job-1',
  vehicleNumber: 'SGP1234A',
  jobPic: 'Ravi Kumar',
};

beforeEach(() => {
  vi.clearAllMocks();
  __resetVepColumnsCache();
  __resetAmendmentColumnsCache();
  m.getMobileUserFromRequest.mockResolvedValue({
    id: 'mu-1',
    email: 'ravi@goldbellcorp.com',
    fullName: 'Ravi Kumar',
  });
  m.getDetailingLock.mockResolvedValue({ locked: false });
  // Default: the visit is eligible for the $25 most claim tests send.
  m.resolveVisitEligibility.mockResolvedValue({ facts: { ordinal: 5, startedAt: null, outcome: 'COMPLETED' }, allowed: 'claim25', reason: null });
  m.recordJobAction.mockResolvedValue(undefined);
  m.earlyJobPaysForReport.mockResolvedValue(false);
  m.findFirst.mockResolvedValue(null);
  m.create.mockResolvedValue({ id: 'rep-1' });
  m.updateMany.mockResolvedValue({ count: 1 });
  m.accrueIncentiveForJob.mockResolvedValue(undefined);
  m.getPool.mockResolvedValue(makePool());
  m.commit.mockResolvedValue(undefined);
  m.rollback.mockResolvedValue(undefined);
  m.releaseToVendor.mockResolvedValue({ kind: 'RELEASED', quotationId: 1, vendorId: 'v-1' });
  m.getLinkedWebAccount.mockResolvedValue({ id: 42 });
  m.checkSubmitSignatures.mockResolvedValue({ ok: true });
});

describe('POST /api/mobile/detailing-reports', () => {
  it('401 unauthenticated', async () => {
    m.getMobileUserFromRequest.mockResolvedValueOnce(null);
    expect((await POST(reportReq(PAYLOAD))).status).toBe(401);
  });

  it('accepts a first submit on an open job', async () => {
    const res = await POST(reportReq(PAYLOAD));
    expect(res.status).toBe(200);
    expect(m.create).toHaveBeenCalledOnce();
  });

  describe('detail date (day-first, never shifted)', () => {
    // Stored through JSON → OPENJSON(date): it must arrive as 'yyyy-MM-dd'. The
    // old Date return serialized local midnight as the previous UTC day.
    const filedDate = () => m.create.mock.calls[0][0].data.detailDate;

    it.each([
      ['2026-04-03', '2026-04-03'],
      ['03/04/2026', '2026-04-03'], // 3 April — not 4 March, not 3 March
      ['13/03/2026', '2026-03-13'],
      ['3 Apr 2026', '2026-04-03'],
      ['2026-04-02T16:30:00.000Z', '2026-04-03'], // that instant is 3 April in Singapore
    ])('%s → %s', async (input, expected) => {
      expect((await POST(reportReq({ ...PAYLOAD, detailDate: input }))).status).toBe(200);
      expect(filedDate()).toBe(expected);
    });

    it.each(['31/02/2026', '04/2026', 'yesterday'])('stores no date for %j rather than guessing', async (input) => {
      expect((await POST(reportReq({ ...PAYLOAD, detailDate: input }))).status).toBe(200);
      expect(filedDate()).toBeNull();
    });
  });

  describe('detail-count reason', () => {
    it('stores the reason the CCR gave for filing more than one detail', async () => {
      expect((await POST(reportReq({ ...PAYLOAD, numberOfDetail: 3, detailReason: '3 sub jobs done' }))).status).toBe(200);
      expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ detailReason: '3 sub jobs done' }) }));
    });

    it('omits the column when no reason was sent (older queued submissions)', async () => {
      expect((await POST(reportReq({ ...PAYLOAD, numberOfDetail: 3 }))).status).toBe(200);
      expect(m.create.mock.calls[0][0].data).not.toHaveProperty('detailReason');
    });
  });

  describe('vehicle outcome (Recovery Form)', () => {
    /** Every SQL string the submit ran against fc_detailing_jobs' status. */
    async function statusUpdates(body: unknown) {
      const pool = makePool();
      m.getPool.mockResolvedValue(pool);
      const res = await POST(reportReq(body));
      const queries = pool.request.mock.results
        .flatMap((r) => (r.value as { query: { mock: { calls: [string][] } } }).query.mock.calls)
        .map(([q]) => q)
        .filter((q) => q.includes('UPDATE fc_detailing_jobs') && q.includes('SET status ='));
      return { res, queries };
    }

    it('closes the job as COMPLETED when the vehicle went back to the customer', async () => {
      const { res, queries } = await statusUpdates({ ...PAYLOAD, vehicleOutcome: 'RETURNED' });
      expect(res.status).toBe(200);
      expect((await res.json()).data).toMatchObject({ jobCompleted: true, scopeCompleted: false });
      expect(queries).toHaveLength(1);
      expect(queries[0]).toContain("SET status = 'COMPLETED'");
    });

    it('parks the job at WORKSHOP when the vehicle was sent to a workshop — the loop stays open', async () => {
      const { res, queries } = await statusUpdates({ ...PAYLOAD, vehicleOutcome: 'WORKSHOP', workshopName: 'MV Changi' });
      expect(res.status).toBe(200);
      expect((await res.json()).data).toMatchObject({ jobCompleted: false, scopeCompleted: true });
      expect(queries).toHaveLength(1);
      expect(queries[0]).toContain("SET status = 'WORKSHOP'");
      // Legacy mirror the Command Center table reads.
      expect(queries[0]).toContain('send_to_workshop = @ws_name');
      expect(queries[0]).not.toContain('completed_by');
      // Never regress a job the CCE already moved on to Ready To Return.
      expect(queries[0]).not.toContain("'READY_RETURN'");
    });

    it('still completes the job when no outcome was sent (detailing form, older queued submits)', async () => {
      const { queries } = await statusUpdates(PAYLOAD);
      expect(queries).toHaveLength(1);
      expect(queries[0]).toContain("SET status = 'COMPLETED'");
    });

    it('400s "Sent to workshop" without a workshop name', async () => {
      const { res } = await statusUpdates({ ...PAYLOAD, vehicleOutcome: 'WORKSHOP' });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain('workshop');
    });

    it('writes the workshop onto this CCR\'s visit pair', async () => {
      const pairs = [{ workshop: 'Planned WS', scope: 'Tow', ccrEmail: 'ravi@goldbellcorp.com', seq: 1 }];
      const pool = makePool([{ workshop_scopes: JSON.stringify(pairs) }]);
      m.getPool.mockResolvedValue(pool);
      const res = await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'WORKSHOP', workshopName: 'MV Changi' }));
      expect(res.status).toBe(200);
      const inputs = pool.request.mock.results
        .flatMap((r) => (r.value as { input: { mock: { calls: [string, unknown, unknown][] } } }).input.mock.calls)
        .filter(([name]) => name === 'ws');
      expect(inputs).toHaveLength(1);
      expect(JSON.parse(inputs[0][2] as string)[0]).toMatchObject({ workshop: 'MV Changi', completed: true });
    });

    it('completes the job and stamps the vendor on the breakdown case when outsourced', async () => {
      const pool = makePool();
      m.getPool.mockResolvedValue(pool);
      const res = await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'OUTSOURCED', towVendor: 'ABC Towing' }));
      expect(res.status).toBe(200);
      expect((await res.json()).data).toMatchObject({ jobCompleted: true });
      const queries = pool.request.mock.results
        .flatMap((r) => (r.value as { query: { mock: { calls: [string][] } } }).query.mock.calls)
        .map(([q]) => q);
      expect(queries.some((q) => q.includes("SET status = 'COMPLETED'"))).toBe(true);
      expect(queries.some((q) => q.includes('UPDATE breakdown_cases') && q.includes('tow_vendor = @vendor'))).toBe(true);
    });

    it('400s "Outsourced" without a vendor', async () => {
      const { res } = await statusUpdates({ ...PAYLOAD, vehicleOutcome: 'OUTSOURCED' });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain('vendor');
    });

    const outcomeCalls = () =>
      m.recordJobAction.mock.calls
        .map(([entry]) => entry as { action: string; detail?: string | null; reason: string })
        .filter((e) => e.action.startsWith('RECOVERY_OUTCOME_'));

    it('records the outcome on the job History once the submit commits', async () => {
      const res = await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'WORKSHOP', workshopName: 'MV Changi' }));
      expect(res.status).toBe(200);
      expect(outcomeCalls()).toEqual([
        expect.objectContaining({
          jobId: PAYLOAD.detailingJobId,
          action: 'RECOVERY_OUTCOME_WORKSHOP',
          detail: 'MV Changi',
          reason: 'Vehicle outcome: Sent to workshop',
        }),
      ]);
      expect(m.commit.mock.invocationCallOrder[0]).toBeLessThan(m.recordJobAction.mock.invocationCallOrder.at(-1) ?? 0);
    });

    describe('vendor portal release (Task 2.8)', () => {
      const flush = () => new Promise((r) => setTimeout(r, 0));

      it('releases a "Sent to workshop" job to its vendor after commit, as the CCR\'s linked web account', async () => {
        const res = await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'WORKSHOP', workshopName: 'MV Changi' }));
        expect(res.status).toBe(200);
        await flush();
        expect(m.getLinkedWebAccount).toHaveBeenCalledWith('ravi@goldbellcorp.com');
        expect(m.releaseToVendor).toHaveBeenCalledOnce();
        expect(m.releaseToVendor).toHaveBeenCalledWith({ detailingJobId: 'job-1', workshopName: 'MV Changi', releasedBy: 42 });
        expect(m.commit.mock.invocationCallOrder[0]).toBeLessThan(m.getLinkedWebAccount.mock.invocationCallOrder[0]);
      });

      it('releases with a null releaser when the CCR has no linked web account', async () => {
        m.getLinkedWebAccount.mockResolvedValueOnce(null);
        await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'WORKSHOP', workshopName: 'MV Changi' }));
        await flush();
        expect(m.releaseToVendor).toHaveBeenCalledWith(expect.objectContaining({ releasedBy: null }));
      });

      it.each([['RETURNED', {}], ['OUTSOURCED', { towVendor: 'ABC Towing' }], ['none', {}]])(
        'does not release for outcome %s', async (outcome, extra) => {
          const body = outcome === 'none' ? PAYLOAD : { ...PAYLOAD, vehicleOutcome: outcome, ...extra };
          expect((await POST(reportReq(body))).status).toBe(200);
          await flush();
          expect(m.releaseToVendor).not.toHaveBeenCalled();
        },
      );

      it('does not release when the submit rolls back', async () => {
        m.commit.mockRejectedValueOnce(new Error('commit failed'));
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
        expect((await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'WORKSHOP', workshopName: 'MV Changi' }))).status).toBe(500);
        await flush();
        expect(m.releaseToVendor).not.toHaveBeenCalled();
        spy.mockRestore();
      });

      it('swallows and logs a release failure — the report still succeeds', async () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
        m.releaseToVendor.mockRejectedValueOnce(new Error('vendor db down'));
        const res = await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'WORKSHOP', workshopName: 'MV Changi' }));
        expect(res.status).toBe(200);
        await flush();
        expect(spy).toHaveBeenCalledWith('[vendor-portal] release failed:', expect.any(Error));
        spy.mockRestore();
      });
    });

    it('records the vendor for Outsourced and no destination for Fixed on site', async () => {
      await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'OUTSOURCED', towVendor: 'ABC Towing' }));
      await POST(reportReq({ ...PAYLOAD, clientReportId: 'crid-2', vehicleOutcome: 'RETURNED' }));
      expect(outcomeCalls().map((e) => [e.action, e.detail])).toEqual([
        ['RECOVERY_OUTCOME_OUTSOURCED', 'ABC Towing'],
        ['RECOVERY_OUTCOME_FIXED', null],
      ]);
    });

    it('records what was outsourced ahead of the vendor', async () => {
      const res = await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'OUTSOURCED', outsourceType: 'TOWING', towVendor: 'ABC Towing' }));
      expect(res.status).toBe(200);
      expect(outcomeCalls().map((e) => [e.action, e.detail])).toEqual([['RECOVERY_OUTCOME_OUTSOURCED', 'Towing · ABC Towing']]);
    });

    // An offline report queued by an older phone bundle carries no type — it must still file.
    it('accepts Outsourced without a type (older phone) and records the vendor alone', async () => {
      const res = await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'OUTSOURCED', towVendor: 'ABC Towing' }));
      expect(res.status).toBe(200);
      expect(outcomeCalls().map((e) => e.detail)).toEqual(['ABC Towing']);
    });

    it('400s an unknown outsourced type', async () => {
      const { res } = await statusUpdates({ ...PAYLOAD, vehicleOutcome: 'OUTSOURCED', outsourceType: 'JETPACK', towVendor: 'ABC' });
      expect(res.status).toBe(400);
    });

    it('ignores a type sent with an outcome other than Outsourced', async () => {
      await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'WORKSHOP', workshopName: 'MV Changi', outsourceType: 'TYRE' }));
      expect(outcomeCalls().map((e) => e.detail)).toEqual(['MV Changi']);
    });

    it('does not record an outcome when none was sent', async () => {
      await POST(reportReq(PAYLOAD));
      expect(outcomeCalls()).toHaveLength(0);
    });

    it('does not record the outcome twice for an offline replay', async () => {
      m.findFirst.mockResolvedValueOnce({ id: 'rep-1', detailingJobId: PAYLOAD.detailingJobId });
      m.getPool.mockResolvedValue(makePool([{ status: 'COMPLETED' }]));
      const res = await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'RETURNED' }));
      expect((await res.json()).data.deduped).toBe(true);
      expect(outcomeCalls()).toHaveLength(0);
    });

    it('keeps the submit successful when the History write fails', async () => {
      m.recordJobAction.mockRejectedValue(new Error('db down'));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const res = await POST(reportReq({ ...PAYLOAD, vehicleOutcome: 'RETURNED' }));
      expect(res.status).toBe(200);
      vi.mocked(console.error).mockRestore();
    });

    it('400s an unknown outcome', async () => {
      const { res } = await statusUpdates({ ...PAYLOAD, vehicleOutcome: 'LOST' });
      expect(res.status).toBe(400);
    });
  });

  it('409s a fresh submit against an already-completed job', async () => {
    m.getDetailingLock.mockResolvedValueOnce({
      locked: true,
      reason: 'This job is already completed. Ask the CCE to reopen it before making any changes.',
    });

    const res = await POST(reportReq({ ...PAYLOAD, clientReportId: 'crid-new' }));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain('already completed');
    expect(m.create).not.toHaveBeenCalled();
  });

  it('409s a fresh submit once this CCR has completed their own scope', async () => {
    m.getDetailingLock.mockResolvedValueOnce({
      locked: true,
      reason: 'You have already completed your part of this job. Ask the CCE to reopen it before making any changes.',
    });
    const res = await POST(reportReq({ ...PAYLOAD, clientReportId: 'crid-new' }));
    expect(res.status).toBe(409);
    expect(m.create).not.toHaveBeenCalled();
  });

  // The offline-critical case: the completion the guard sees was caused by the
  // very submit being replayed, so dedupe has to win over the 409.
  it('still returns the original success for an idempotent replay of an accepted report', async () => {
    m.findFirst.mockResolvedValueOnce({ id: 'rep-1', detailingJobId: 'job-1' });
    m.getPool.mockResolvedValue(makePool([{ status: 'COMPLETED' }]));
    m.getDetailingLock.mockResolvedValue({
      locked: true,
      reason: 'This job is already completed. Ask the CCE to reopen it before making any changes.',
    });

    const res = await POST(reportReq(PAYLOAD));

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data).toMatchObject({ id: 'rep-1', deduped: true, jobCompleted: true });
    expect(m.create).not.toHaveBeenCalled();
    // Dedupe short-circuits ahead of the guard — it is never consulted.
    expect(m.getDetailingLock).not.toHaveBeenCalled();
  });

  describe('overtime', () => {
    it('accepts a submit with no overtime and stores no overtime columns', async () => {
      const res = await POST(reportReq(PAYLOAD));
      expect(res.status).toBe(200);
      expect(m.create.mock.calls[0][0].data).not.toHaveProperty('overtimeStart');
      expect(m.create.mock.calls[0][0].data).not.toHaveProperty('overtimeHours');
    });

    it('derives the hours server-side rather than trusting the device', async () => {
      const res = await POST(
        reportReq({
          ...PAYLOAD,
          overtimeStart: '17:30',
          overtimeEnd: '20:00',
          overtimeReason: 'Workshop released the vehicle late',
        }),
      );
      expect(res.status).toBe(200);
      expect(m.create.mock.calls[0][0].data).toMatchObject({
        overtimeStart: '17:30',
        overtimeEnd: '20:00',
        overtimeHours: 2.5,
        overtimeReason: 'Workshop released the vehicle late',
      });
    });

    it('wraps a past-midnight window', async () => {
      await POST(reportReq({ ...PAYLOAD, overtimeStart: '22:00', overtimeEnd: '01:15' }));
      expect(m.create.mock.calls[0][0].data).toMatchObject({ overtimeHours: 3.3 });
    });

    it('400s a start time without an end time', async () => {
      const res = await POST(reportReq({ ...PAYLOAD, overtimeStart: '17:30' }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain('both the overtime start and end');
      expect(m.create).not.toHaveBeenCalled();
    });

    it('400s an end time without a start time', async () => {
      const res = await POST(reportReq({ ...PAYLOAD, overtimeEnd: '20:00' }));
      expect(res.status).toBe(400);
      expect(m.create).not.toHaveBeenCalled();
    });

    it('400s a malformed clock value', async () => {
      const res = await POST(
        reportReq({ ...PAYLOAD, overtimeStart: '7:30pm', overtimeEnd: '20:00' }),
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain('HH:mm');
      expect(m.create).not.toHaveBeenCalled();
    });

    it('400s a reason past the column width', async () => {
      const res = await POST(reportReq({ ...PAYLOAD, overtimeReason: 'x'.repeat(201) }));
      expect(res.status).toBe(400);
      expect(m.create).not.toHaveBeenCalled();
    });
  });

  describe('claim mirror (fc_runner_submissions)', () => {
    /** Pool that routes each query text through `answer` and records every
     *  (query, inputs) pair so the test can assert on the SQL actually sent. */
    function makeRoutedPool(answer: (q: string) => Record<string, unknown>[]) {
      const sent: { query: string; inputs: Record<string, unknown> }[] = [];
      const queries: string[] = [];
      const pool = {
        sent,
        queries,
        request: vi.fn(() => {
          const inputs: Record<string, unknown> = {};
          const c: Record<string, unknown> = {};
          c.input = vi.fn((name: string, _type: unknown, value: unknown) => {
            inputs[name] = value;
            return c;
          });
          c.query = vi.fn(async (q: string) => {
            sent.push({ query: q, inputs });
            queries.push(q);
            return { recordset: q.includes('sp_getapplock') ? [{ result: 0 }] : q.includes('COL_LENGTH') && !answer(q).length ? [{ ready: 1 }] : answer(q), rowsAffected: [1] };
          });
          return c;
        }),
      };
      return pool;
    }

    const CLAIM_PAYLOAD = { ...PAYLOAD, numberOfDetail: 1, majorJobClaim: '25', totalTripAllowance: 27 };
    /** What the just-created report looks like when the mirror re-reads it. */
    const FILED_25 = { number_of_detail: 1, major_job_claim: '25', total_trip_allowance: 27 };

    const isClaimLookup = (q: string) => /FROM fc_runner_submissions/i.test(q);
    // The effective-reports SELECT (computeClaimTotals) — aliased `dr`, so the
    // AUTO-cleanup DELETE on the same table does not match; the failed-visit
    // SELECT (failed_at IS NOT NULL) is excluded so its money is not doubled.
    const isFiledReports = (q: string) => /FROM detailing_reports dr\b/i.test(q) && !/failed_at IS NOT NULL/i.test(q);
    const insertOf = (pool: ReturnType<typeof makeRoutedPool>) =>
      pool.sent.find((s) => /INSERT INTO fc_runner_submissions/i.test(s.query));
    const updateOf = (pool: ReturnType<typeof makeRoutedPool>) =>
      pool.sent.find((s) => /UPDATE fc_runner_submissions/i.test(s.query));

    it('inserts a PENDING MOBILE claim carrying the major-job tier on a first submit', async () => {
      const pool = makeRoutedPool((q) => (isFiledReports(q) ? [FILED_25] : []));
      m.getPool.mockResolvedValue(pool);

      expect((await POST(reportReq(CLAIM_PAYLOAD))).status).toBe(200);

      const insert = insertOf(pool);
      expect(insert).toBeDefined();
      expect(insert!.inputs).toMatchObject({ major_tier: 'TIER_2', major_amount: 25, trip_total: 27, num_details: 1 });
      expect(updateOf(pool)).toBeUndefined();
    });

    // The bug: a claim row for this (job, CCR) already existed — a
    // scope-completed AUTO claim, an earlier visit, a reopen — and the filed
    // form's $25 tier was silently dropped, so the Incentives ledger never saw
    // it. ux_rs_job_user allows one row per (job, CCR), so it must be updated.
    it('writes the filed tier onto an existing PENDING claim instead of dropping it', async () => {
      const pool = makeRoutedPool((q) =>
        isClaimLookup(q) ? [{ id: 7, approval_status: 'PENDING' }] : isFiledReports(q) ? [FILED_25] : [],
      );
      m.getPool.mockResolvedValue(pool);

      expect((await POST(reportReq(CLAIM_PAYLOAD))).status).toBe(200);

      const update = updateOf(pool);
      expect(update).toBeDefined();
      expect(update!.query).toMatch(/major_claim_amount = @major_amount/);
      expect(update!.query).toMatch(/approval_status = 'PENDING'/);
      expect(update!.inputs).toMatchObject({ id: 7, major_tier: 'TIER_2', major_amount: 25, trip_total: 27 });
      expect(insertOf(pool)).toBeUndefined();
    });

    it('sums every report this CCR filed on the job (-01 then -02 visit)', async () => {
      const pool = makeRoutedPool((q) =>
        isClaimLookup(q)
          ? [{ id: 7, approval_status: 'PENDING' }]
          : isFiledReports(q)
            ? [{ number_of_detail: 1, major_job_claim: null, total_trip_allowance: 2 }, FILED_25]
            : [],
      );
      m.getPool.mockResolvedValue(pool);

      expect((await POST(reportReq(CLAIM_PAYLOAD))).status).toBe(200);

      expect(updateOf(pool)!.inputs).toMatchObject({ num_details: 2, major_tier: 'TIER_2', major_amount: 25, trip_total: 29 });
    });

    it('clears stale overtime on the claim when the filed report declares none', async () => {
      const pool = makeRoutedPool((q) =>
        isClaimLookup(q) ? [{ id: 7, approval_status: 'PENDING' }] : isFiledReports(q) ? [FILED_25] : [],
      );
      m.getPool.mockResolvedValue(pool);

      await POST(reportReq(CLAIM_PAYLOAD));

      const update = updateOf(pool)!;
      expect(update.query).toMatch(/overtime_hours = @ot_hours/);
      expect(update.inputs).toMatchObject({ ot_start: null, ot_end: null, ot_hours: null, ot_reason: null });
    });

    it('leaves a claim finance already actioned untouched and logs it', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const pool = makeRoutedPool((q) =>
        isClaimLookup(q) ? [{ id: 7, approval_status: 'APPROVED' }] : isFiledReports(q) ? [FILED_25] : [],
      );
      m.getPool.mockResolvedValue(pool);

      expect((await POST(reportReq(CLAIM_PAYLOAD))).status).toBe(200);

      expect(insertOf(pool)).toBeUndefined();
      expect(updateOf(pool)).toBeUndefined();
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('already APPROVED'));
      errorSpy.mockRestore();
    });

    it('ignores superseded reports when mirroring the claim', async () => {
      const pool = makeRoutedPool((q) =>
        isClaimLookup(q) ? [{ id: 7, approval_status: 'PENDING' }]
        : isFiledReports(q) ? [{ id: 'r2', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: 'r1' }]
        : [],
      );
      m.getPool.mockResolvedValue(pool);
      expect((await POST(reportReq(CLAIM_PAYLOAD))).status).toBe(200);
      const filedQuery = pool.queries.find((q: string) => isFiledReports(q))!;
      expect(filedQuery).toMatch(/superseded_at IS NULL/);
      expect(updateOf(pool)!.inputs).toMatchObject({ num_details: 2 });
    });

    it('400s a visit seq below 1 (pair seqs are 1-based)', async () => {
      expect((await POST(reportReq({ ...CLAIM_PAYLOAD, visitSeq: 0 }))).status).toBe(400);
      expect(m.create).not.toHaveBeenCalled();
    });

    it('stores the visit seq on the report', async () => {
      m.getPool.mockResolvedValue(makeRoutedPool(() => []));
      expect((await POST(reportReq({ ...CLAIM_PAYLOAD, visitSeq: 2 }))).status).toBe(200);
      expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ visitSeq: 2 }) }));
    });

    describe('until scripts/add-claim-amendments.ts has run', () => {
      const isAmendCheck = (q: string) => /COL_LENGTH\('fc_runner_submissions',\s*'amendment_count'\)/.test(q);
      const legacyPool = (claim: Record<string, unknown>[]) =>
        makeRoutedPool((q) => (isAmendCheck(q) ? [{ ready: 0 }] : isClaimLookup(q) ? claim : isFiledReports(q) ? [FILED_25] : []));

      it('updates the claim without the amendment columns, sums without the superseded predicate, drops visitSeq and logs once', async () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const pool = legacyPool([{ id: 7, approval_status: 'PENDING' }]);
        m.getPool.mockResolvedValue(pool);
        expect((await POST(reportReq({ ...CLAIM_PAYLOAD, visitSeq: 2 }))).status).toBe(200);
        const check = pool.queries.find((q: string) => isAmendCheck(q))!;
        expect(check).toMatch(/COL_LENGTH\('detailing_reports',\s*'visit_seq'\)/);
        const update = updateOf(pool)!;
        expect(update.query).not.toMatch(/amendment_count|derived_from_report_ids|projected_at/);
        expect(update.inputs).toMatchObject({ major_tier: 'TIER_2', trip_total: 27 });
        const filed = pool.queries.find((q: string) => isFiledReports(q))!;
        expect(filed).not.toMatch(/superseded_at|supersedes_report_id/);
        expect(m.create.mock.calls[0][0].data).not.toHaveProperty('visitSeq');
        expect(err).toHaveBeenCalledWith(expect.stringContaining('add-claim-amendments'));
        err.mockRestore();
      });

      it('inserts the claim without the amendment columns', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const pool = legacyPool([]);
        m.getPool.mockResolvedValue(pool);
        expect((await POST(reportReq(CLAIM_PAYLOAD))).status).toBe(200);
        const insert = insertOf(pool)!;
        expect(insert.query).not.toMatch(/amendment_count|derived_from_report_ids|projected_at/);
        expect(insert.query).toMatch(/approval_status/);
        expect(insert.inputs).toMatchObject({ major_tier: 'TIER_2', num_details: 1 });
        vi.mocked(console.error).mockRestore();
      });
    });

    describe('auto-row cleanup on submit', () => {
      const cleanupOf = (pool: ReturnType<typeof makeRoutedPool>) =>
        pool.sent.find((s) => /DELETE FROM detailing_reports/.test(s.query))!;

      it('never deletes a superseded auto row', async () => {
        const pool = makeRoutedPool(() => []);
        m.getPool.mockResolvedValue(pool);
        expect((await POST(reportReq(CLAIM_PAYLOAD))).status).toBe(200);
        const cleanup = cleanupOf(pool);
        expect(cleanup.query).toMatch(/auto_claimed = 1/);
        expect(cleanup.query).toMatch(/superseded_at IS NULL/);
        expect(cleanup.query).not.toMatch(/visit_seq = @visit_seq/);
      });

      it('scopes the cleanup to the filed visit when the form carries a visit seq', async () => {
        const pool = makeRoutedPool(() => []);
        m.getPool.mockResolvedValue(pool);
        expect((await POST(reportReq({ ...CLAIM_PAYLOAD, visitSeq: 2 }))).status).toBe(200);
        const cleanup = cleanupOf(pool);
        expect(cleanup.query).toMatch(/\(visit_seq IS NULL OR visit_seq = @visit_seq\)/);
        expect(cleanup.inputs).toMatchObject({ visit_seq: 2 });
      });

      it('keeps the old DELETE text until scripts/add-claim-amendments.ts has run', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const isAmendCheck = (q: string) => /COL_LENGTH\('fc_runner_submissions',\s*'amendment_count'\)/.test(q);
        const pool = makeRoutedPool((q) => (isAmendCheck(q) ? [{ ready: 0 }] : []));
        m.getPool.mockResolvedValue(pool);
        expect((await POST(reportReq({ ...CLAIM_PAYLOAD, visitSeq: 2 }))).status).toBe(200);
        const cleanup = cleanupOf(pool);
        expect(cleanup.query).not.toMatch(/superseded_at/);
        expect(cleanup.query).not.toMatch(/visit_seq/);
        vi.mocked(console.error).mockRestore();
      });
    });

    it('does not delete the failed-visit claim when the form is filed', async () => {
      const pool = makeRoutedPool(() => []);
      m.getPool.mockResolvedValue(pool);
      await POST(reportReq(CLAIM_PAYLOAD));
      const cleanup = pool.queries.find((q: string) => /DELETE FROM fc_runner_submissions/.test(q))!;
      expect(cleanup).toMatch(/source = 'AUTO'/);
      expect(cleanup).toMatch(/NOT EXISTS/);
      expect(cleanup).toMatch(/failed_at IS NOT NULL/);
    });
  });

  it('replays a scope-only completion as still-open so the CCR sees the same outcome', async () => {
    m.findFirst.mockResolvedValueOnce({ id: 'rep-2', detailingJobId: 'job-1' });
    m.getPool.mockResolvedValue(makePool([{ status: 'IN_PROGRESS' }]));

    const res = await POST(reportReq(PAYLOAD));

    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      deduped: true,
      jobCompleted: false,
      scopeCompleted: true,
    });
  });
});


describe('atomic detailing completion', () => {
  it('commits the report and required effects together', async () => {
    expect((await POST(reportReq(PAYLOAD))).status).toBe(200);
    expect(m.commit).toHaveBeenCalledOnce();
    expect(m.rollback).not.toHaveBeenCalled();
  });
  it('rolls back the report when a required dispatch update fails', async () => {
    m.updateMany.mockRejectedValueOnce(new Error('dispatch unavailable'));
    expect((await POST(reportReq(PAYLOAD))).status).toBe(500);
    expect(m.rollback).toHaveBeenCalledOnce();
    expect(m.commit).not.toHaveBeenCalled();
  });
  it('retries a failed submission without acknowledging an uncommitted report', async () => {
    m.updateMany.mockRejectedValueOnce(new Error('dispatch unavailable'));
    expect((await POST(reportReq(PAYLOAD))).status).toBe(500);
    expect((await POST(reportReq(PAYLOAD))).status).toBe(200);
    expect(m.create).toHaveBeenCalledTimes(2);
    expect(m.rollback).toHaveBeenCalledOnce();
    expect(m.commit).toHaveBeenCalledOnce();
  });
  it('rolls back when claim creation fails after report and completion writes', async () => {
    const pool = makePool();
    const originalRequest = pool.request.getMockImplementation()!;
    pool.request.mockImplementation(() => {
      const req = originalRequest() as { query: ReturnType<typeof vi.fn> };
      const query = req.query.getMockImplementation() as (q: string) => Promise<{ recordset: Record<string, unknown>[]; rowsAffected: number[] }>;
      req.query.mockImplementation(async (q: string) => {
        if (q.includes('INSERT INTO fc_runner_submissions')) throw new Error('claim unavailable');
        return query(q);
      });
      return req;
    });
    m.getPool.mockResolvedValue(pool);
    expect((await POST(reportReq({ ...PAYLOAD, numberOfDetail: 1 }))).status).toBe(500);
    expect(m.create).toHaveBeenCalledOnce();
    expect(m.rollback).toHaveBeenCalledOnce();
    expect(m.commit).not.toHaveBeenCalled();
  });
  it('rolls back instead of claiming completion when the guarded update changes no row', async () => {
    const pool = makePool();
    const originalRequest = pool.request.getMockImplementation()!;
    pool.request.mockImplementation(() => {
      const req = originalRequest() as { query: ReturnType<typeof vi.fn> };
      const query = req.query.getMockImplementation() as (q: string) => Promise<{ recordset: Record<string, unknown>[]; rowsAffected: number[] }>;
      req.query.mockImplementation(async (q: string) => q.includes("SET status = 'COMPLETED'")
        ? { recordset: [], rowsAffected: [0] } : query(q));
      return req;
    });
    m.getPool.mockResolvedValue(pool);
    expect((await POST(reportReq(PAYLOAD))).status).toBe(500);
    expect(m.rollback).toHaveBeenCalledOnce();
    expect(m.commit).not.toHaveBeenCalled();
  });
  it('accepts READY_RETURN in the authoritative completion update', async () => {
    const pool = makePool();
    m.getPool.mockResolvedValue(pool);
    expect((await POST(reportReq(PAYLOAD))).status).toBe(200);
    const queries = pool.request.mock.results.flatMap((r) => {
      const req = r.value as { query: ReturnType<typeof vi.fn> };
      return req.query.mock.calls.map(([q]) => String(q));
    });
    expect(queries.find(q => q.includes("SET status = 'COMPLETED'"))).toContain("'READY_RETURN'");
  });
});

describe('vehicle expense vehicle role + VEP fields', () => {
  function makeRoutedPool(answer: (q: string) => Record<string, unknown>[]) {
    const sent: { query: string; inputs: Record<string, unknown> }[] = [];
    const pool = {
      sent,
      request: vi.fn(() => {
        const inputs: Record<string, unknown> = {};
        const c: Record<string, unknown> = {};
        c.input = vi.fn((name: string, _type: unknown, value: unknown) => { inputs[name] = value; return c; });
        c.query = vi.fn(async (q: string) => {
          sent.push({ query: q, inputs });
          return { recordset: q.includes('sp_getapplock') ? [{ result: 0 }] : q.includes('COL_LENGTH') && !answer(q).length ? [{ ready: 1 }] : answer(q), rowsAffected: [1] };
        });
        return c;
      }),
    };
    return pool;
  }
  const isVepCheck = (q: string) => /sys\.columns/i.test(q);
  const EXPENSES = [
    { type: 'Petrol', amount: 30.99, billableToCustomer: false, ccrClaim: true, forVehicle: 'USER', vehicleNumber: 'SGP1234A' },
    { type: 'Car Park', amount: 2, billableToCustomer: false, ccrClaim: true, forVehicle: 'REPLACEMENT', vehicleNumber: 'SMC3685J' },
    { type: 'ERP', amount: 4, billableToCustomer: true, ccrClaim: false },
  ];

  it('400s an unknown expense vehicle role', async () => {
    const res = await POST(reportReq({ ...PAYLOAD, vehicleExpenses: [{ type: 'ERP', amount: 1, billableToCustomer: false, ccrClaim: false, forVehicle: 'OTHER' }] }));
    expect(res.status).toBe(400);
    expect(m.create).not.toHaveBeenCalled();
  });

  it('stores VEP + replacement fuel when the columns exist', async () => {
    m.getPool.mockResolvedValue(makeRoutedPool((q) => (isVepCheck(q) ? [{ n: 3 }] : [])));
    expect((await POST(reportReq({ ...PAYLOAD, vepNumber: 'V1', replacementVepNumber: 'V2', replacementFuelType: 'DIESEL' }))).status).toBe(200);
    expect(m.create.mock.calls[0][0].data).toMatchObject({ vepNumber: 'V1', replacementVepNumber: 'V2', replacementFuelType: 'DIESEL' });
  });

  it('drops VEP fields (and logs once) when the migration has not run', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getPool.mockResolvedValue(makeRoutedPool((q) => (isVepCheck(q) ? [{ n: 0 }] : [])));
    expect((await POST(reportReq({ ...PAYLOAD, vepNumber: 'V1' }))).status).toBe(200);
    expect(m.create.mock.calls[0][0].data).not.toHaveProperty('vepNumber');
    expect(err).toHaveBeenCalledWith(expect.stringContaining('add-report-vep-columns'));
    err.mockRestore();
  });

  it('mirrors CCR-claim expenses into the user / replacement buckets of the runner claim', async () => {
    const pool = makeRoutedPool((q) => (isVepCheck(q) ? [{ n: 3 }] : /FROM detailing_reports/i.test(q) ? [{ number_of_detail: 1, major_job_claim: null, total_trip_allowance: 2 }] : []));
    m.getPool.mockResolvedValue(pool);
    expect((await POST(reportReq({ ...PAYLOAD, vehicleExpenses: EXPENSES }))).status).toBe(200);
    const insert = pool.sent.find((s) => /INSERT INTO fc_runner_submissions/i.test(s.query));
    expect(insert).toBeDefined();
    expect(insert!.query).toMatch(/veh_expense_amount/);
    expect(insert!.inputs).toMatchObject({
      veh_decl: 1, veh_amt: 30.99, veh_rem: 'SGP1234A · Petrol $30.99',
      rpl_decl: 1, rpl_amt: 2, rpl_rem: 'SMC3685J · Car Park $2.00',
    });
  });

});

describe('major job claim eligibility on submit', () => {
  const CLAIM = { ...PAYLOAD, numberOfDetail: 1, majorJobClaim: '40', totalTripAllowance: 42 };

  it('files the report with the tier lowered to what the visit allows and logs why', async () => {
    m.getPool.mockResolvedValue(makePool([]));
    m.resolveVisitEligibility.mockResolvedValue({
      facts: { ordinal: 5, startedAt: '2026-09-29T00:10:00Z', outcome: 'COMPLETED' }, allowed: 'claim25', reason: null,
    });
    expect((await POST(reportReq(CLAIM))).status).toBe(200);
    expect(m.create.mock.calls[0][0].data).toMatchObject({ majorJobClaim: '25', totalTripAllowance: 25 });
    expect(m.recordJobAction).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'job-1', action: 'CLAIM_TIER_ADJUSTED', reason: 'Major job claim $40 lowered to $25',
    }));
  });

  it('drops the tier when the visit is not eligible, still filing the report', async () => {
    m.getPool.mockResolvedValue(makePool([]));
    m.resolveVisitEligibility.mockResolvedValue({
      facts: { ordinal: 3, startedAt: null, outcome: 'COMPLETED' }, allowed: null,
      reason: 'Unlocks from your 5th visit of the day — this is visit 3.',
    });
    expect((await POST(reportReq(CLAIM))).status).toBe(200);
    const data = m.create.mock.calls[0][0].data;
    expect(data.majorJobClaim).toBeUndefined();
    expect(data.totalTripAllowance).toBe(2);
    expect(m.recordJobAction).toHaveBeenCalledWith(expect.objectContaining({
      reason: 'Major job claim $40 removed', detail: 'Unlocks from your 5th visit of the day — this is visit 3.',
    }));
  });

  it('keeps an eligible tier and pays it flat (an old phone that added $2 is corrected)', async () => {
    m.getPool.mockResolvedValue(makePool([]));
    m.resolveVisitEligibility.mockResolvedValue({ facts: { ordinal: 6, startedAt: null, outcome: 'COMPLETED' }, allowed: 'claim40', reason: null });
    expect((await POST(reportReq(CLAIM))).status).toBe(200);
    expect(m.create.mock.calls[0][0].data).toMatchObject({ majorJobClaim: '40', totalTripAllowance: 40 });
    expect(m.recordJobAction).not.toHaveBeenCalled();
  });
});

describe('Early Job $25 on submit', () => {
  const EARLY = { ...PAYLOAD, numberOfDetail: 1, majorJobClaim: '25', totalTripAllowance: 27 };
  const NOT_ELIGIBLE = {
    facts: { ordinal: 1, startedAt: '2026-10-14T00:20:00Z', outcome: 'COMPLETED' }, allowed: null,
    reason: 'Unlocks from your 5th visit of the day — this is visit 1.',
  };

  it('keeps the locked $25 when the Early Job pays, although the 5th-visit rule allows nothing', async () => {
    m.getPool.mockResolvedValue(makePool([]));
    m.resolveVisitEligibility.mockResolvedValue(NOT_ELIGIBLE);
    m.earlyJobPaysForReport.mockResolvedValue(true);
    expect((await POST(reportReq(EARLY))).status).toBe(200);
    expect(m.create.mock.calls[0][0].data).toMatchObject({ majorJobClaim: '25', totalTripAllowance: 25 });
    expect(m.recordJobAction).not.toHaveBeenCalled();
    expect(m.earlyJobPaysForReport).toHaveBeenCalledWith(expect.anything(), 'job-1', expect.objectContaining({ visitSeq: null, mobileUserId: 'mu-1', email: 'ravi@goldbellcorp.com' }));
  });

  it('keeps a $40 the rule allows even while the Early Job pays (higher amount wins)', async () => {
    m.getPool.mockResolvedValue(makePool([]));
    m.resolveVisitEligibility.mockResolvedValue({ ...NOT_ELIGIBLE, allowed: 'claim40' });
    m.earlyJobPaysForReport.mockResolvedValue(true);
    expect((await POST(reportReq({ ...EARLY, majorJobClaim: '40', totalTripAllowance: 42 }))).status).toBe(200);
    expect(m.create.mock.calls[0][0].data).toMatchObject({ majorJobClaim: '40', totalTripAllowance: 40 });
  });

  it('strips the $25 when the Early Job is held (LATE / untagged)', async () => {
    m.getPool.mockResolvedValue(makePool([]));
    m.resolveVisitEligibility.mockResolvedValue(NOT_ELIGIBLE);
    expect((await POST(reportReq(EARLY))).status).toBe(200);
    const data = m.create.mock.calls[0][0].data;
    expect(data.majorJobClaim).toBeUndefined();
    expect(data.totalTripAllowance).toBe(2);
  });

  it('strips the $25, logs with context and notes it in History when the Early Job check errors', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getPool.mockResolvedValue(makePool([]));
    m.resolveVisitEligibility.mockResolvedValue(NOT_ELIGIBLE);
    m.earlyJobPaysForReport.mockRejectedValue(new Error('db down'));
    expect((await POST(reportReq(EARLY))).status).toBe(200);
    expect(m.create.mock.calls[0][0].data.majorJobClaim).toBeUndefined();
    expect(err).toHaveBeenCalledWith(expect.stringContaining('job job-1'), expect.any(Error));
    expect(m.recordJobAction).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'job-1', reason: 'Early Job check failed — $25 held for Traffic',
    }));
    err.mockRestore();
  });
});

describe('voucher signatures (sign gates)', () => {
  const MISSING = {
    ok: false,
    reason: 'Sign on the voucher first: Customer car · In, Replacement · Out',
    missing: ['Customer car · In', 'Replacement · Out'],
  } as const;

  /** A report from a phone bundle that knows the sign gates (I4 transition marker). */
  const GATED = { ...PAYLOAD, signGates: true };

  it('files the report when every required stage is signed', async () => {
    const res = await POST(reportReq({ ...GATED, vehicleOutcome: 'WORKSHOP', workshopName: 'MV Changi' }));
    expect(res.status).toBe(200);
    expect(m.create).toHaveBeenCalledOnce();
    expect(m.checkSubmitSignatures).toHaveBeenCalledWith(
      'job-1',
      { email: 'ravi@goldbellcorp.com', fullName: 'Ravi Kumar' },
      'WORKSHOP',
      false,
    );
  });

  it('passes the stays-out choice made at the Submit press to the check (I3)', async () => {
    await POST(reportReq({ ...GATED, replacementStaysOut: true }));
    expect(m.checkSubmitSignatures).toHaveBeenCalledWith('job-1', expect.anything(), null, true);
  });

  it('a report with no signGates marker (an older phone bundle) is not checked and files (I4)', async () => {
    m.checkSubmitSignatures.mockResolvedValue(MISSING);
    const res = await POST(reportReq(PAYLOAD));
    expect(res.status).toBe(200);
    expect(m.checkSubmitSignatures).not.toHaveBeenCalled();
    expect(m.create).toHaveBeenCalledOnce();
  });

  it('409 SIGNATURES_MISSING with the stage labels, and writes nothing', async () => {
    m.checkSubmitSignatures.mockResolvedValue(MISSING);
    const res = await POST(reportReq(GATED));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      code: 'SIGNATURES_MISSING',
      error: 'Sign on the voucher first: Customer car · In, Replacement · Out',
      missing: ['Customer car · In', 'Replacement · Out'],
    });
    expect(m.create).not.toHaveBeenCalled();
    expect(m.updateMany).not.toHaveBeenCalled();
    expect(m.resolveVisitEligibility).not.toHaveBeenCalled();
    expect(m.accrueIncentiveForJob).not.toHaveBeenCalled();
  });

  it('checks after the job lock: a completed job still answers JOB_COMPLETED', async () => {
    m.checkSubmitSignatures.mockResolvedValue(MISSING);
    m.getDetailingLock.mockResolvedValue({ locked: true, reason: 'This job is already completed.' });
    const res = await POST(reportReq(GATED));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('JOB_COMPLETED');
    expect(m.checkSubmitSignatures).not.toHaveBeenCalled();
  });

  it('an idempotent replay of an accepted clientReportId still answers 200 without re-checking', async () => {
    m.checkSubmitSignatures.mockResolvedValue(MISSING);
    m.findFirst.mockResolvedValueOnce({ id: 'rep-1', detailingJobId: 'job-1' });
    m.getPool.mockResolvedValue(makePool([{ status: 'IN_PROGRESS' }]));
    const res = await POST(reportReq(GATED));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ id: 'rep-1', deduped: true });
    expect(m.checkSubmitSignatures).not.toHaveBeenCalled();
  });

  it('a report with no job is not checked', async () => {
    m.checkSubmitSignatures.mockResolvedValue(MISSING);
    const res = await POST(reportReq({ clientReportId: 'crid-9', vehicleNumber: 'SGP1234A', signGates: true }));
    expect(res.status).toBe(200);
    expect(m.checkSubmitSignatures).not.toHaveBeenCalled();
  });
});
