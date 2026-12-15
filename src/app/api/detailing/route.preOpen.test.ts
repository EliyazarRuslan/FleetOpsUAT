// Pre-open delivery guard on Command Center Add job (plan Task 4.6). The real
// guard runs over a fake read pool; the override and warn writers are spies.
// Add job is guard-only: creating a job is not a handover (E1), so nothing is
// consumed. PATCH (replacement assigns) is not guarded (E6).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  requirePrincipalAction: vi.fn(),
  hasSchema: vi.fn(),
  verifyHandoverJob: vi.fn(),
  getEnumSetting: vi.fn(),
  consumePreOpen: vi.fn(),
  latest: [] as Record<string, unknown>[],
  readQueries: [] as string[],
}));

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.getUserFromRequest,
  AuthError: class AuthError extends Error {
    constructor(message: string, public status = 403) { super(message); }
  },
}));
vi.mock('@/lib/maximoDb', () => ({ maximoDbState: () => ({ kind: 'unset' }), getMaximoDbPool: vi.fn() }));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { VarChar: () => 'VarChar', NVarChar: Object.assign(() => 'NVarChar', { toString: () => 'NVarChar' }), Int: 'Int' },
}));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn(), logActionAudit: vi.fn() }));
vi.mock('@/server/accessControl', () => ({ requirePrincipalAction: m.requirePrincipalAction }));
vi.mock('@/server/fieldPermissions', () => ({
  filterEditableFields: vi.fn(),
  canEditField: vi.fn(),
  canViewModule: vi.fn(async () => true),
  canCreateInModule: vi.fn(async () => true),
}));
vi.mock('@/server/detailing/laneRankColumn', () => ({
  ensureLaneRankColumn: vi.fn(async () => true),
  laneRankColumnKnown: () => true,
}));
vi.mock('@/server/claims/earlyJobTagging', () => ({ autoTagAfterSave: vi.fn(async () => {}) }));
vi.mock('@/server/sync/detailingToWorkshop', () => ({ syncDetailingToWorkshop: vi.fn() }));
vi.mock('@/server/vendorPortal/release', () => ({ releaseToVendor: vi.fn() }));
vi.mock('@/server/events', () => ({ pushDetailingAdded: vi.fn(), pushBreakdownNew: vi.fn(), pushRunnerUpdate: vi.fn() }));
vi.mock('@/server/appSettings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/appSettings')>()),
  getEnumSetting: m.getEnumSetting,
}));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('@/server/preopen/handoverJob', () => ({ verifyHandoverJob: m.verifyHandoverJob }));
vi.mock('@/server/preopen/consume', () => ({ consumePreOpen: m.consumePreOpen, lapsePreOpen: vi.fn() }));
vi.mock('@/server/accidents/bookingHold', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/accidents/bookingHold')>();
  return { ...actual, guardBooking: vi.fn(actual.guardBooking), recordBookingOverride: vi.fn(async () => null) };
});
vi.mock('@/server/preopen/guard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/preopen/guard')>();
  return {
    ...actual,
    guardPreOpen: vi.fn(actual.guardPreOpen),
    recordPreOpenOverride: vi.fn(async () => null),
    recordPreOpenWarning: vi.fn(async () => {}),
  };
});

import { POST } from './route';
import { recordBookingOverride } from '@/server/accidents/bookingHold';
import { PREOPEN_CLEAR, guardPreOpen, recordPreOpenOverride, recordPreOpenWarning } from '@/server/preopen/guard';

function recordingPool(rowsList: unknown[][] = []) {
  let i = 0;
  const queries: string[] = [];
  // One spy over every query, so invocationCallOrder orders queries against other spies.
  const onQuery = vi.fn();
  return {
    queries,
    onQuery,
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async (q: string) => { queries.push(q); onQuery(q); return { recordset: rowsList[i++] || [] }; }),
      };
      return c;
    }),
  };
}

const readPool = {
  request: () => {
    const r = {
      input: () => r,
      query: async (q: string) => {
        m.readQueries.push(q);
        return { recordset: q.includes('fc_preopen_checks') ? m.latest : [] };
      },
    };
    return r;
  },
};

const postReq = (body: unknown) => new NextRequest('http://localhost/api/detailing', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const HAPPY = () => recordingPool([[], [{ cnt: 0 }], [{ next_order: 1 }], []]);
const USER = { userId: 1, email: 'u@x.com', role: 'manager' };
const CHECK = '6f1c1d1e-0000-4000-8000-000000000001';
const REASON = 'Customer cannot wait, QC tomorrow';
const OPEN_RENTAL = { date: '2099-01-01', timeSlot: 'OPEN_RENTAL', vehicleNumber: 'SBA1234X' };
const IN_PREP = {
  id: CHECK, ref: 'POC-2026-00012', status: 'IN_PREP', consumed_at: null, lapsed_at: null, consumed_ref: null, used_since_pass: 0,
};
const IN_PREP_STATE = { plate: 'SBA1234X', kind: 'NOT_PASSED', checkId: CHECK, ref: 'POC-2026-00012', status: 'IN_PREP' };
const inserted = (pool: ReturnType<typeof recordingPool>) => pool.queries.some((q) => q.includes('INSERT INTO fc_detailing_jobs'));
const insertOrder = (pool: ReturnType<typeof recordingPool>) => {
  const idx = pool.queries.findIndex((q) => q.includes('INSERT INTO fc_detailing_jobs'));
  return pool.onQuery.mock.invocationCallOrder[idx];
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
  m.latest = [];
  m.readQueries.length = 0;
  m.getUserFromRequest.mockResolvedValue(USER);
  m.requirePrincipalAction.mockResolvedValue(USER);
  m.getReadPool.mockResolvedValue(readPool);
  m.hasSchema.mockResolvedValue(true);
  m.verifyHandoverJob.mockResolvedValue(null);
  m.getEnumSetting.mockResolvedValue('block');
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/detailing — pre-open delivery guard', () => {
  it('flag off: same 201 body keys, no pre-open read, override in the body ignored', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    m.latest = [IN_PREP];
    const pool = HAPPY();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(postReq({ ...OPEN_RENTAL, preOpenOverride: { reason: 'x' } }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['success', 'data']);
    expect(await vi.mocked(guardPreOpen).mock.results[0].value).toBe(PREOPEN_CLEAR);
    // The read pool still serves slot limits (pre-existing); nothing pre-open touches either pool.
    expect(m.readQueries.some((q) => /preopen|rental_events/i.test(q))).toBe(false);
    expect(m.hasSchema).not.toHaveBeenCalled();
    expect(pool.queries.some((q) => q.includes('fc_preopen_checks'))).toBe(false);
    expect(pool.queries.some((q) => q.includes('preOpen') || q.includes('pre_open'))).toBe(false);
    expect(m.getEnumSetting).not.toHaveBeenCalled();
    // Called with CLEAR, which carries no override and no warn mode, so they write nothing.
    expect(vi.mocked(recordPreOpenOverride).mock.calls[0][0]).toBe(PREOPEN_CLEAR);
    expect(vi.mocked(recordPreOpenWarning).mock.calls[0][0]).toBe(PREOPEN_CLEAR);
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('OPEN_RENTAL guards the own vehicle with the body override', async () => {
    m.getPool.mockResolvedValue(HAPPY());
    const override = { reason: REASON };
    await POST(postReq({ ...OPEN_RENTAL, preOpenOverride: override }));
    expect(guardPreOpen).toHaveBeenCalledWith(USER, 'SBA1234X', override);
  });

  it('RETURNS with a replacement guards nothing (the replacement is not guarded, E6)', async () => {
    m.latest = [IN_PREP];
    m.getPool.mockResolvedValue(HAPPY());
    const res = await POST(postReq({ date: '2099-01-01', timeSlot: 'RETURNS', vehicleNumber: 'SBA1234X', replacementVehicle: 'SNEW2B' }));
    expect(res.status).toBe(201);
    expect(guardPreOpen).toHaveBeenCalledWith(USER, null, undefined);
    expect(await vi.mocked(guardPreOpen).mock.results[0].value).toBe(PREOPEN_CLEAR);
    expect(m.readQueries.some((q) => q.includes('fc_preopen_checks'))).toBe(false);
  });

  it("a servicing job guards nothing (the customer's own car is coming in)", async () => {
    m.latest = [IN_PREP];
    m.getPool.mockResolvedValue(HAPPY());
    const res = await POST(postReq({ date: '2099-01-01', timeSlot: '0930', vehicleNumber: 'SBA1234X' }));
    expect(res.status).toBe(201);
    expect(guardPreOpen).toHaveBeenCalledWith(USER, null, undefined);
    expect(await vi.mocked(guardPreOpen).mock.results[0].value).toBe(PREOPEN_CLEAR);
  });

  it('BLOCK: 409 PREOPEN_REQUIRED before any insert', async () => {
    m.latest = [IN_PREP];
    const pool = HAPPY();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(postReq(OPEN_RENTAL));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'PREOPEN_REQUIRED', plate: 'SBA1234X', status: 'IN_PREP', canOverride: true });
    expect(inserted(pool)).toBe(false);
    expect(recordBookingOverride).not.toHaveBeenCalled();
    expect(recordPreOpenOverride).not.toHaveBeenCalled();
  });

  it('override: audited with the job id after the accident audit and before the INSERT; nothing consumed', async () => {
    m.latest = [IN_PREP];
    const pool = HAPPY();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(postReq({ ...OPEN_RENTAL, preOpenOverride: { reason: REASON } }));
    expect(res.status).toBe(201);
    const body = await res.json();
    const guard = await vi.mocked(guardPreOpen).mock.results[0].value;
    expect(guard).toMatchObject({ ok: true, override: { reason: REASON } });
    expect(recordPreOpenOverride).toHaveBeenCalledWith(guard, USER, { where: 'Command Center job', ref: body.data.id });
    const auditOrder = vi.mocked(recordPreOpenOverride).mock.invocationCallOrder[0];
    expect(vi.mocked(recordBookingOverride).mock.invocationCallOrder[0]).toBeLessThan(auditOrder);
    expect(auditOrder).toBeLessThan(insertOrder(pool));
    expect(m.consumePreOpen).not.toHaveBeenCalled();
    expect(body).not.toHaveProperty('preOpenWarning');
  });

  it('an override whose audit cannot be written fails the create before the INSERT', async () => {
    m.latest = [IN_PREP];
    const pool = HAPPY();
    m.getPool.mockResolvedValue(pool);
    vi.mocked(recordPreOpenOverride).mockResolvedValueOnce(
      NextResponse.json({ success: false, code: 'OVERRIDE_AUDIT_FAILED' }, { status: 503 }),
    );
    const res = await POST(postReq({ ...OPEN_RENTAL, preOpenOverride: { reason: REASON } }));
    expect(res.status).toBe(503);
    expect(inserted(pool)).toBe(false);
  });

  it('VALID: creates the job, no settings read, no new response key, nothing consumed', async () => {
    m.latest = [{ ...IN_PREP, status: 'QC_PASSED' }];
    m.getPool.mockResolvedValue(HAPPY());
    const res = await POST(postReq(OPEN_RENTAL));
    expect(res.status).toBe(201);
    expect(Object.keys(await res.json())).toEqual(['success', 'data']);
    expect(m.getEnumSetting).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('WARN: creates the job, reports preOpenWarning and logs a WARN event against the job', async () => {
    m.latest = [IN_PREP];
    m.getEnumSetting.mockResolvedValue('warn');
    const pool = HAPPY();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(postReq(OPEN_RENTAL));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.preOpenWarning).toEqual(IN_PREP_STATE);
    const guard = await vi.mocked(guardPreOpen).mock.results[0].value;
    expect(recordPreOpenWarning).toHaveBeenCalledWith(guard, { userId: 1 }, { where: 'Command Center job', ref: body.data.id });
    expect(vi.mocked(recordPreOpenWarning).mock.invocationCallOrder[0]).toBeGreaterThan(insertOrder(pool));
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });
});

vi.mock('@/server/detailing/agreementColumns', () => ({ agreementColumnsReady: async () => true }));
