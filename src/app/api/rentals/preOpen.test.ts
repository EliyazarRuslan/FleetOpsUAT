// Pre-open delivery guard on the web Open Rentals check-out and exchange
// (plan Task 4.4). The real guard runs over a fake read pool; the override and
// warn writers and consumePreOpen are spies, so the route's wiring and its
// ordering are what is under test.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const m = vi.hoisted(() => ({
  requireModuleAction: vi.fn(),
  requirePrincipalAction: vi.fn(),
  findUnique: vi.fn(),
  recordRentalEvent: vi.fn(),
  changeVehicleStatus: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  hasSchema: vi.fn(),
  verifyHandoverJob: vi.fn(),
  resolveHandoffDetailingJob: vi.fn(),
  getEnumSetting: vi.fn(),
  consumePreOpen: vi.fn(),
  latest: [] as Record<string, unknown>[],
  queries: [] as string[],
}));

const readPool = {
  request: () => {
    const r = {
      input: () => r,
      query: async (q: string) => {
        m.queries.push(q);
        return { recordset: q.includes('fc_preopen_checks') ? m.latest : [] };
      },
    };
    return r;
  },
};

vi.mock('@/lib/auth', () => ({ AuthError: class AuthError extends Error { constructor(msg: string, public status = 403) { super(msg); } } }));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool, getPool: m.getPool, sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int' },
}));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction, requirePrincipalAction: m.requirePrincipalAction }));
vi.mock('@/server/db', () => ({ db: { vehicle: { findUnique: m.findUnique } } }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.changeVehicleStatus }));
vi.mock('@/server/rentalEvents', () => ({ recordRentalEvent: m.recordRentalEvent }));
vi.mock('@/server/voucherIssue', () => ({ issueVoucher: vi.fn() }));
vi.mock('@/server/audit', () => ({ logActionAudit: vi.fn(async () => {}) }));
vi.mock('@/server/appSettings', () => ({ getEnumSetting: m.getEnumSetting }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('@/server/preopen/handoverJob', () => ({
  verifyHandoverJob: m.verifyHandoverJob, resolveHandoffDetailingJob: m.resolveHandoffDetailingJob,
}));
// The exchange's EXCHANGE_IN lapse (Task 4.8) is covered by rentals/preOpenLapse.test.ts.
vi.mock('@/server/preopen/consume', () => ({ consumePreOpen: m.consumePreOpen, lapsePreOpen: vi.fn(async () => ({ lapsed: false })) }));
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

import { guardBooking, recordBookingOverride } from '@/server/accidents/bookingHold';
import { PREOPEN_CLEAR, guardPreOpen, recordPreOpenOverride, recordPreOpenWarning } from '@/server/preopen/guard';
import { POST as checkOut } from './check-out/route';
import { POST as exchange } from './exchange/route';

const USER = { userId: 4, email: 'cce@x', role: 'cce', roles: ['cce'] };
const CHECK = '6f1c1d1e-0000-4000-8000-000000000001';
const REASON = 'Customer cannot wait, QC tomorrow';
const HOLD = { level: 'WARN', plate: 'SBB2B', caseId: 'c1', incidentNo: 'ACC-2026-00001', status: 'REPORTED', severity: 'MINOR' } as const;
const row = (over: Record<string, unknown> = {}) => ({
  id: CHECK, ref: 'POC-2026-00012', status: 'QC_PASSED', consumed_at: null, lapsed_at: null, consumed_ref: null,
  used_since_pass: 0, ...over,
});
const IN_PREP = row({ status: 'IN_PREP' });
const IN_PREP_STATE = { plate: 'SBB2B', kind: 'NOT_PASSED', checkId: CHECK, ref: 'POC-2026-00012', status: 'IN_PREP' };
const post = (path: string, body: unknown) =>
  new NextRequest(`http://x/api/rentals/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const order = (fn: unknown) => vi.mocked(fn as () => unknown).mock.invocationCallOrder[0];

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
  m.latest = [];
  m.queries.length = 0;
  m.requireModuleAction.mockResolvedValue(USER);
  m.requirePrincipalAction.mockResolvedValue(USER);
  m.findUnique.mockImplementation(async ({ where }: { where: { vehicleNumber: string } }) => ({ id: `v-${where.vehicleNumber}` }));
  m.recordRentalEvent.mockReset().mockResolvedValueOnce(41).mockResolvedValueOnce(42);
  m.changeVehicleStatus.mockResolvedValue(undefined);
  m.getReadPool.mockResolvedValue(readPool);
  m.getPool.mockResolvedValue(readPool);
  m.hasSchema.mockResolvedValue(true);
  m.verifyHandoverJob.mockResolvedValue(null);
  m.resolveHandoffDetailingJob.mockResolvedValue(null);
  m.getEnumSetting.mockResolvedValue('block');
  m.consumePreOpen.mockResolvedValue({ consumed: true, checkId: CHECK });
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/rentals/check-out — pre-open guard', () => {
  it('flag off: same 201 body, no pre-open read, no consume, body keys ignored', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    m.latest = [IN_PREP];
    const res = await checkOut(post('check-out', {
      vehicleNumber: 'SBB2B', preOpenOverride: { reason: 'x' }, preOpenJobId: 'x'.repeat(500),
    }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(await vi.mocked(guardPreOpen).mock.results[0].value).toBe(PREOPEN_CLEAR);
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.resolveHandoffDetailingJob).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
    // Called with CLEAR, which carries no override, so it writes nothing.
    expect(vi.mocked(recordPreOpenOverride).mock.calls[0][0]).toBe(PREOPEN_CLEAR);
  });

  it('guards the vehicle handed out with the body override and the Open Rentals (jobs.id) handoff id', async () => {
    m.latest = [row()];
    const override = { reason: REASON };
    await checkOut(post('check-out', { vehicleNumber: 'SBB2B', preOpenOverride: override, preOpenJobId: ' jab12 ' }));
    expect(guardPreOpen).toHaveBeenCalledWith(USER, 'SBB2B', override, { handoffJobId: 'jab12' });
  });

  it('Q12: the jobs.id is resolved to the plate\'s Command Center job, then verified; consume keys on job:<detailing id>', async () => {
    m.latest = [row()];
    m.resolveHandoffDetailingJob.mockResolvedValue('cdet9');
    m.verifyHandoverJob.mockResolvedValue('cdet9');
    await checkOut(post('check-out', { vehicleNumber: 'SBB2B', preOpenJobId: 'jab12' }));
    expect(m.resolveHandoffDetailingJob).toHaveBeenCalledWith('jab12', 'SBB2B');
    expect(m.verifyHandoverJob).toHaveBeenCalledWith('cdet9', 'SBB2B', null);
    expect(m.consumePreOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'RENTAL_CHECK_OUT', ref: 'job:cdet9' }));
  });

  it('Q12: after Delivered on the Command Center job consumed the check, the web check-out of its handoff is clear', async () => {
    m.latest = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:cdet9' })];
    m.resolveHandoffDetailingJob.mockResolvedValue('cdet9');
    m.verifyHandoverJob.mockResolvedValue('cdet9');
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B', preOpenJobId: 'jab12' }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('an unresolvable handoff id keys nothing: falls back to event:<id>', async () => {
    m.latest = [row()];
    await checkOut(post('check-out', { vehicleNumber: 'SBB2B', preOpenJobId: 'jab12' }));
    expect(m.verifyHandoverJob).toHaveBeenCalledWith(null, 'SBB2B', null);
    expect(m.consumePreOpen).toHaveBeenCalledWith(expect.objectContaining({ ref: 'event:41' }));
  });

  it('flag on: a malformed preOpenJobId is a 400 before any write', async () => {
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B', preOpenJobId: '   ' }));
    expect(res.status).toBe(400);
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
  });

  it('BLOCK: 409 PREOPEN_REQUIRED, no rental event, no status change, no consume', async () => {
    m.latest = [IN_PREP];
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'PREOPEN_REQUIRED', plate: 'SBB2B', status: 'IN_PREP', canOverride: true });
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
    expect(m.changeVehicleStatus).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('override: audited BEFORE the hand-out with the accident ref, then consumed as OVERRIDE', async () => {
    m.latest = [IN_PREP];
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B', bookingId: 'BK-9', preOpenOverride: { reason: REASON } }));
    expect(res.status).toBe(201);
    const guard = await vi.mocked(guardPreOpen).mock.results[0].value;
    expect(recordPreOpenOverride).toHaveBeenCalledWith(guard, USER, { where: 'Rental check-out', ref: 'booking BK-9' });
    expect(order(recordBookingOverride)).toBeLessThan(order(recordPreOpenOverride));
    expect(order(recordPreOpenOverride)).toBeLessThan(m.recordRentalEvent.mock.invocationCallOrder[0]);
    expect(m.consumePreOpen).toHaveBeenCalledWith(expect.objectContaining({ plate: 'SBB2B', kind: 'OVERRIDE', ref: 'event:41' }));
    expect(m.consumePreOpen.mock.invocationCallOrder[0]).toBeGreaterThan(m.recordRentalEvent.mock.invocationCallOrder[0]);
  });

  it('an override whose audit cannot be written fails the check-out before any write', async () => {
    m.latest = [IN_PREP];
    vi.mocked(recordPreOpenOverride).mockResolvedValueOnce(
      NextResponse.json({ success: false, code: 'OVERRIDE_AUDIT_FAILED' }, { status: 503 }),
    );
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B', preOpenOverride: { reason: REASON } }));
    expect(res.status).toBe(503);
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
    expect(m.changeVehicleStatus).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('VALID: consumes as RENTAL_CHECK_OUT on event:<id>, no new response key, no settings read', async () => {
    m.latest = [row()];
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.getEnumSetting).not.toHaveBeenCalled();
    expect(m.consumePreOpen).toHaveBeenCalledWith(expect.objectContaining({
      plate: 'SBB2B', kind: 'RENTAL_CHECK_OUT', ref: 'event:41', actor: { userId: 4 },
    }));
  });

  it('a verified job: consumes on job:<id>', async () => {
    m.latest = [row()];
    m.resolveHandoffDetailingJob.mockResolvedValue('job-7');
    m.verifyHandoverJob.mockResolvedValue('job-7');
    await checkOut(post('check-out', { vehicleNumber: 'SBB2B', preOpenJobId: 'jab12' }));
    expect(m.verifyHandoverJob).toHaveBeenCalledWith('job-7', 'SBB2B', null);
    expect(m.consumePreOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'RENTAL_CHECK_OUT', ref: 'job:job-7' }));
  });

  it('SAME_HANDOVER: a check consumed by this job is clear — no 409, no new consume', async () => {
    m.latest = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:job-7' })];
    m.verifyHandoverJob.mockResolvedValue('job-7');
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B', preOpenJobId: 'job-7' }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.getEnumSetting).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('WARN: checks out, reports preOpenWarning, writes a WARN_HANDOVER event, does not consume', async () => {
    m.latest = [IN_PREP];
    m.getEnumSetting.mockResolvedValue('warn');
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect(res.status).toBe(201);
    expect((await res.json()).preOpenWarning).toEqual(IN_PREP_STATE);
    const guard = await vi.mocked(guardPreOpen).mock.results[0].value;
    expect(recordPreOpenWarning).toHaveBeenCalledWith(guard, { userId: 4 }, { where: 'Rental check-out', ref: 'event:41' }, { handedOver: true });
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('both guards block: the accident 409 first, then the pre-open 409 on the accident-override retry', async () => {
    m.latest = [IN_PREP];
    vi.mocked(guardBooking)
      .mockResolvedValueOnce({ ok: false, response: NextResponse.json({ success: false, code: 'ACCIDENT_HOLD' }, { status: 409 }) })
      .mockResolvedValueOnce({ ok: true, hold: HOLD, override: { reason: REASON, holds: [HOLD] } });
    const first = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect((await first.json()).code).toBe('ACCIDENT_HOLD');
    expect(guardPreOpen).not.toHaveBeenCalled();
    const retry = await checkOut(post('check-out', { vehicleNumber: 'SBB2B', accidentHoldOverride: { reason: REASON } }));
    expect(retry.status).toBe(409);
    expect((await retry.json()).code).toBe('PREOPEN_REQUIRED');
    expect(recordBookingOverride).not.toHaveBeenCalled();
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
  });
});

describe('POST /api/rentals/exchange — pre-open guard', () => {
  const body = { outgoingVehicle: 'SBA1A', incomingVehicle: 'SBB2B' };

  it('flag off: same 201 body keys, no pre-open read, no consume', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    m.latest = [IN_PREP];
    const res = await exchange(post('exchange', { ...body, preOpenOverride: { reason: 'x' }, preOpenJobId: 'job-7' }));
    expect(res.status).toBe(201);
    expect(Object.keys(await res.json())).toEqual(['success', 'data']);
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('guards only the incoming vehicle, with no job key', async () => {
    m.latest = [row()];
    await exchange(post('exchange', { ...body, preOpenJobId: 'job-7' }));
    expect(guardPreOpen).toHaveBeenCalledWith(USER, 'SBB2B', undefined);
    expect(m.verifyHandoverJob).toHaveBeenCalledWith(undefined, 'SBB2B', null);
  });

  it('BLOCK: 409 before either rental event', async () => {
    m.latest = [IN_PREP];
    const res = await exchange(post('exchange', body));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('PREOPEN_REQUIRED');
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('VALID: consumes as EXCHANGE on exchange:<ref>', async () => {
    m.latest = [row()];
    const json = await (await exchange(post('exchange', body))).json();
    expect(Object.keys(json)).toEqual(['success', 'data']);
    expect(m.consumePreOpen).toHaveBeenCalledWith(expect.objectContaining({
      plate: 'SBB2B', kind: 'EXCHANGE', ref: `exchange:${json.data.exchangeRef}`, actor: { userId: 4 },
    }));
  });

  it('override: audited with the exchange ref before either event, then consumed as OVERRIDE', async () => {
    m.latest = [IN_PREP];
    const json = await (await exchange(post('exchange', { ...body, preOpenOverride: { reason: REASON } }))).json();
    const guard = await vi.mocked(guardPreOpen).mock.results[0].value;
    expect(recordPreOpenOverride).toHaveBeenCalledWith(guard, USER, { where: 'Rental exchange', ref: json.data.exchangeRef });
    expect(order(recordPreOpenOverride)).toBeLessThan(m.recordRentalEvent.mock.invocationCallOrder[0]);
    expect(m.consumePreOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'OVERRIDE', ref: `exchange:${json.data.exchangeRef}` }));
  });

  it('an override whose audit cannot be written fails the exchange before either event', async () => {
    m.latest = [IN_PREP];
    vi.mocked(recordPreOpenOverride).mockResolvedValueOnce(
      NextResponse.json({ success: false, code: 'OVERRIDE_AUDIT_FAILED' }, { status: 503 }),
    );
    expect((await exchange(post('exchange', { ...body, preOpenOverride: { reason: REASON } }))).status).toBe(503);
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
  });

  it('WARN: records the exchange, reports preOpenWarning, writes a WARN_HANDOVER event', async () => {
    m.latest = [IN_PREP];
    m.getEnumSetting.mockResolvedValue('warn');
    const json = await (await exchange(post('exchange', body))).json();
    expect(json.preOpenWarning).toEqual(IN_PREP_STATE);
    expect(recordPreOpenWarning).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'warn' }), { userId: 4 }, { where: 'Rental exchange', ref: `exchange:${json.data.exchangeRef}` }, { handedOver: true },
    );
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });
});
