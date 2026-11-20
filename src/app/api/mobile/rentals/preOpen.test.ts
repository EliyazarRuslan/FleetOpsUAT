// Pre-open delivery guard on the phone's rental hand-out and exchange (plan
// Task 4.5). The real guard runs over a fake read pool; the warn writer and
// consumePreOpen are spies, so the route's wiring and its ordering are what is
// under test. No override on the phone: a block says "ask the office".
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const m = vi.hoisted(() => ({
  mobileUser: vi.fn(),
  resolveWebUserId: vi.fn(),
  findUnique: vi.fn(),
  recordRentalEvent: vi.fn(),
  changeVehicleStatus: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  hasSchema: vi.fn(),
  verifyHandoverJob: vi.fn(),
  getEnumSetting: vi.fn(),
  consumePreOpen: vi.fn(),
  latest: [] as Record<string, unknown>[],
}));

const readPool = {
  request: () => {
    const r = {
      input: () => r,
      query: async (q: string) => ({ recordset: q.includes('fc_preopen_checks') ? m.latest : [] }),
    };
    return r;
  },
};

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.mobileUser }));
vi.mock('@/lib/mobile/resolveWebUserId', () => ({ resolveWebUserId: m.resolveWebUserId }));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool, getPool: m.getPool, sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int' },
}));
vi.mock('@/server/db', () => ({ db: { vehicle: { findUnique: m.findUnique } } }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.changeVehicleStatus }));
vi.mock('@/server/rentalEvents', () => ({ recordRentalEvent: m.recordRentalEvent }));
vi.mock('@/server/voucherIssue', () => ({ issueVoucher: vi.fn() }));
vi.mock('@/server/appSettings', () => ({ getEnumSetting: m.getEnumSetting }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('@/server/preopen/handoverJob', () => ({ verifyHandoverJob: m.verifyHandoverJob }));
// The exchange's EXCHANGE_IN lapse (Task 4.8) is covered by rentals/preOpenLapse.test.ts.
vi.mock('@/server/preopen/consume', () => ({ consumePreOpen: m.consumePreOpen, lapsePreOpen: vi.fn(async () => ({ lapsed: false })) }));
vi.mock('@/server/accidents/bookingHold', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/accidents/bookingHold')>();
  return { ...actual, guardMobileBooking: vi.fn(actual.guardMobileBooking) };
});
vi.mock('@/server/preopen/guard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/preopen/guard')>();
  return {
    ...actual,
    guardMobilePreOpen: vi.fn(actual.guardMobilePreOpen),
    recordPreOpenWarning: vi.fn(async () => {}),
  };
});

import { guardMobileBooking } from '@/server/accidents/bookingHold';
import { PREOPEN_CLEAR, guardMobilePreOpen, recordPreOpenWarning } from '@/server/preopen/guard';
import { POST as checkOut } from './check-out/route';
import { POST as exchange } from './exchange/route';

const CHECK = '6f1c1d1e-0000-4000-8000-000000000001';
const ACTOR = { userId: 9, mobileUserId: 'mu1' };
const CALLER = { fullName: 'Ccr One', email: 'ccr@x' };
const row = (over: Record<string, unknown> = {}) => ({
  id: CHECK, ref: 'POC-2026-00012', status: 'QC_PASSED', consumed_at: null, lapsed_at: null, consumed_ref: null,
  used_since_pass: 0, ...over,
});
const IN_PREP = row({ status: 'IN_PREP' });
const IN_PREP_STATE = { plate: 'SBB2B', kind: 'NOT_PASSED', checkId: CHECK, ref: 'POC-2026-00012', status: 'IN_PREP' };
const post = (p: string, body: unknown) =>
  new NextRequest(`http://x/api/mobile/rentals/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
  m.latest = [];
  m.mobileUser.mockResolvedValue({ id: 'mu1', email: 'ccr@x', fullName: 'Ccr One' });
  m.resolveWebUserId.mockResolvedValue(9);
  m.findUnique.mockImplementation(async ({ where }: { where: { vehicleNumber: string } }) => ({ id: `v-${where.vehicleNumber}` }));
  m.recordRentalEvent.mockReset().mockResolvedValueOnce(41).mockResolvedValueOnce(42);
  m.changeVehicleStatus.mockResolvedValue(undefined);
  m.getReadPool.mockResolvedValue(readPool);
  m.getPool.mockResolvedValue(readPool);
  m.hasSchema.mockResolvedValue(true);
  m.verifyHandoverJob.mockResolvedValue(null);
  m.getEnumSetting.mockResolvedValue('block');
  m.consumePreOpen.mockResolvedValue({ consumed: true, checkId: CHECK });
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/mobile/rentals/check-out — pre-open guard', () => {
  it('flag off: same 200 body, no pre-open read, no consume, no warning', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    m.latest = [IN_PREP];
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B', bookingId: 'job-7', preOpenOverride: { reason: 'x' } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(await vi.mocked(guardMobilePreOpen).mock.results[0].value).toBe(PREOPEN_CLEAR);
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.verifyHandoverJob).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
    expect(recordPreOpenWarning).not.toHaveBeenCalled();
  });

  it('guards the vehicle handed out, keyed by the Command Center job sent as bookingId', async () => {
    m.latest = [row()];
    await checkOut(post('check-out', { vehicleNumber: 'SBB2B', bookingId: 'job-7' }));
    expect(guardMobilePreOpen).toHaveBeenCalledWith('SBB2B', { jobId: 'job-7', assignee: CALLER });
    await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect(guardMobilePreOpen).toHaveBeenLastCalledWith('SBB2B', { jobId: null, assignee: CALLER });
  });

  it('BLOCK: 409 "ask the office", no override, no rental event, no consume', async () => {
    m.latest = [IN_PREP];
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B', preOpenOverride: { reason: 'Customer cannot wait at all' } }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: 'PREOPEN_REQUIRED', plate: 'SBB2B', status: 'IN_PREP', canOverride: false,
      error: 'Ask the office to finish the pre-open QC for SBB2B before handing it over.',
    });
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('BLOCK: a replayed job id whose consumption predates a return is not SAME_HANDOVER — 409, nothing recorded', async () => {
    m.latest = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:job-7', returned_since_consume: 1 })];
    m.verifyHandoverJob.mockResolvedValue('job-7');
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B', bookingId: 'job-7' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'PREOPEN_REQUIRED', kind: 'USED', canOverride: false });
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('the accident block comes first: no pre-open guard', async () => {
    vi.mocked(guardMobileBooking).mockResolvedValueOnce({
      ok: false, response: NextResponse.json({ success: false, code: 'ACCIDENT_HOLD', canOverride: false }, { status: 409 }),
    });
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect((await res.json()).code).toBe('ACCIDENT_HOLD');
    expect(guardMobilePreOpen).not.toHaveBeenCalled();
  });

  it('VALID: consumes as RENTAL_CHECK_OUT on event:<id> after the event, same 200 body, no settings read', async () => {
    m.latest = [row()];
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.getEnumSetting).not.toHaveBeenCalled();
    expect(m.consumePreOpen).toHaveBeenCalledWith({
      plate: 'SBB2B', kind: 'RENTAL_CHECK_OUT', ref: 'event:41', actor: ACTOR, guardKind: 'VALID',
    });
    expect(m.consumePreOpen.mock.invocationCallOrder[0]).toBeGreaterThan(m.recordRentalEvent.mock.invocationCallOrder[0]);
  });

  it('a verified job: consumes on job:<id>', async () => {
    m.latest = [row()];
    m.verifyHandoverJob.mockResolvedValue('job-7');
    await checkOut(post('check-out', { vehicleNumber: 'SBB2B', bookingId: 'job-7' }));
    expect(m.verifyHandoverJob).toHaveBeenCalledWith('job-7', 'SBB2B', CALLER);
    expect(m.consumePreOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'RENTAL_CHECK_OUT', ref: 'job:job-7' }));
  });

  it('same job twice: after Delivered on job J consumed the check, the hand-out for J is clear', async () => {
    m.latest = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:job-7' })];
    m.verifyHandoverJob.mockResolvedValue('job-7');
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B', bookingId: 'job-7' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.getEnumSetting).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('WARN: 200, preOpenWarning inside data (mobileApi.post returns json.data), WARN_HANDOVER event, no consume', async () => {
    m.latest = [IN_PREP];
    m.getEnumSetting.mockResolvedValue('warn');
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({ success: true, data: { eventId: 41, preOpenWarning: IN_PREP_STATE } });
    const guard = await vi.mocked(guardMobilePreOpen).mock.results[0].value;
    expect(recordPreOpenWarning).toHaveBeenCalledWith(guard, ACTOR, { where: 'Mobile rental check-out', ref: 'event:41' }, { handedOver: true });
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });
});

describe('POST /api/mobile/rentals/exchange — pre-open guard', () => {
  const body = { outgoingVehicle: 'SBA1A', incomingVehicle: 'SBB2B' };

  it('flag off: same 201 body keys, no pre-open read, no consume', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    m.latest = [IN_PREP];
    const res = await exchange(post('exchange', body));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(Object.keys(json)).toEqual(['success', 'data']);
    expect(Object.keys(json.data)).toEqual(['exchangeRef']);
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('guards only the incoming vehicle, with no job key', async () => {
    m.latest = [row()];
    await exchange(post('exchange', body));
    expect(guardMobilePreOpen).toHaveBeenCalledWith('SBB2B');
    expect(m.verifyHandoverJob).toHaveBeenCalledWith(undefined, 'SBB2B', null);
  });

  it('BLOCK: 409 with canOverride false before either rental event', async () => {
    m.latest = [IN_PREP];
    const res = await exchange(post('exchange', body));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'PREOPEN_REQUIRED', canOverride: false });
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
    expect(m.changeVehicleStatus).not.toHaveBeenCalled();
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });

  it('VALID: 201, consumes as EXCHANGE on exchange:<ref> after both events', async () => {
    m.latest = [row()];
    const res = await exchange(post('exchange', body));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(Object.keys(json)).toEqual(['success', 'data']);
    expect(m.consumePreOpen).toHaveBeenCalledWith({
      plate: 'SBB2B', kind: 'EXCHANGE', ref: `exchange:${json.data.exchangeRef}`, actor: ACTOR, guardKind: 'VALID',
    });
    expect(m.consumePreOpen.mock.invocationCallOrder[0]).toBeGreaterThan(m.recordRentalEvent.mock.invocationCallOrder[1]);
  });

  it('WARN: 201, preOpenWarning inside data, WARN_HANDOVER event, no consume', async () => {
    m.latest = [IN_PREP];
    m.getEnumSetting.mockResolvedValue('warn');
    const res = await exchange(post('exchange', body));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.data.preOpenWarning).toEqual(IN_PREP_STATE);
    expect(json.preOpenWarning).toBeUndefined();
    expect(recordPreOpenWarning).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'warn' }), ACTOR, { where: 'Mobile rental exchange', ref: `exchange:${json.data.exchangeRef}` }, { handedOver: true },
    );
    expect(m.consumePreOpen).not.toHaveBeenCalled();
  });
});

describe('mobile RentalForm submit', () => {
  // A 409 from these routes can only become a permanent offline failure if the
  // submit is queued. It is online-only (mobileApi.post), never the offline queue.
  it('posts online through mobileApi.post and does not enqueue', () => {
    const src = readFileSync(path.join(process.cwd(), 'src/app/m/(app)/rentals/_components/RentalForm.tsx'), 'utf8');
    expect(src).toMatch(/mobileApi\.post</);
    expect(src).not.toMatch(/@\/lib\/offline/);
    expect(src).not.toMatch(/\benqueue\w*\(/);
  });
});
