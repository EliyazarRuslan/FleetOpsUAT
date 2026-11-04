// Pre-open lapse on a physical return of the plate (plan Task 4.8, owner
// decision Q1): a rental CHECK_IN, EXCHANGE_IN or PICKUP — web and phone —
// lapses an unconsumed QC pass. lapsePreOpen is a spy (the real one runs for the
// flag-off cases), so the route's wiring, its ordering and its unchanged
// response are what is under test.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  requireModuleAction: vi.fn(),
  requireModuleView: vi.fn(),
  mobileUser: vi.fn(),
  resolveWebUserId: vi.fn(),
  findUnique: vi.fn(),
  recordRentalEvent: vi.fn(),
  changeVehicleStatus: vi.fn(),
  finalizeOpenRentalClose: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  hasSchema: vi.fn(),
  consumePreOpen: vi.fn(),
  lapsePreOpen: vi.fn(),
  realLapse: null as null | ((...args: unknown[]) => Promise<unknown>),
}));

vi.mock('@/lib/auth', () => ({ AuthError: class AuthError extends Error { constructor(msg: string, public status = 403) { super(msg); } } }));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool, getPool: m.getPool, sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int' },
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.mobileUser }));
vi.mock('@/lib/mobile/resolveWebUserId', () => ({ resolveWebUserId: m.resolveWebUserId }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction, requireModuleView: m.requireModuleView }));
vi.mock('@/server/db', () => ({ db: { vehicle: { findUnique: m.findUnique } } }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.changeVehicleStatus }));
vi.mock('@/server/rentalEvents', () => ({ recordRentalEvent: m.recordRentalEvent }));
vi.mock('@/server/voucherIssue', () => ({ issueVoucher: vi.fn() }));
vi.mock('@/server/audit', () => ({ logActionAudit: vi.fn(async () => {}) }));
vi.mock('@/server/closeRental', () => ({ finalizeOpenRentalClose: m.finalizeOpenRentalClose }));
vi.mock('@/server/appSettings', () => ({ getEnumSetting: vi.fn(async () => 'block') }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('@/server/preopen/consume', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/preopen/consume')>();
  m.realLapse = actual.lapsePreOpen as (...args: unknown[]) => Promise<unknown>;
  return { ...actual, consumePreOpen: m.consumePreOpen, lapsePreOpen: m.lapsePreOpen };
});
// The incoming plate's delivery guard is covered by preOpen.test.ts; here it is clear.
vi.mock('@/server/preopen/guard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/preopen/guard')>();
  return {
    ...actual,
    guardPreOpen: vi.fn(async () => actual.PREOPEN_CLEAR),
    guardMobilePreOpen: vi.fn(async () => actual.PREOPEN_CLEAR),
  };
});

import { POST as webCheckIn } from './check-in/route';
import { POST as webPickup } from './pickup/route';
import { POST as webExchange } from './exchange/route';
import { POST as mobileCheckIn } from '../mobile/rentals/check-in/route';
import { POST as mobilePickup } from '../mobile/rentals/pickup/route';
import { POST as mobileExchange } from '../mobile/rentals/exchange/route';

const USER = { userId: 4, email: 'cce@x', role: 'cce', roles: ['cce'] };
const WEB_ACTOR = { userId: 4 };
const MOBILE_ACTOR = { userId: 9, mobileUserId: 'mu1' };
const CHECK = '6f1c1d1e-0000-4000-8000-000000000001';
const post = (url: string, body: unknown) =>
  new NextRequest(`http://x${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const first = (fn: { mock: { invocationCallOrder: number[] } }) => fn.mock.invocationCallOrder[0];
const useRealLapse = () => m.lapsePreOpen.mockImplementation((...args: unknown[]) => m.realLapse!(...args));

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
  m.requireModuleAction.mockResolvedValue(USER);
  m.requireModuleView.mockResolvedValue(USER);
  m.mobileUser.mockResolvedValue({ id: 'mu1', email: 'ccr@x' });
  m.resolveWebUserId.mockResolvedValue(9);
  m.findUnique.mockImplementation(async ({ where }: { where: { vehicleNumber: string } }) => ({ id: `v-${where.vehicleNumber}` }));
  m.recordRentalEvent.mockReset().mockResolvedValueOnce(41).mockResolvedValueOnce(42);
  m.changeVehicleStatus.mockResolvedValue(undefined);
  m.finalizeOpenRentalClose.mockResolvedValue(undefined);
  m.hasSchema.mockResolvedValue(true);
  m.consumePreOpen.mockResolvedValue({ consumed: false });
  m.lapsePreOpen.mockReset().mockResolvedValue({ lapsed: true, checkId: CHECK });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('POST /api/rentals/check-in — pre-open lapse', () => {
  const body = { vehicleNumber: 'SBB2B', bookingId: 'BK-9', openRentalJobId: 'job-7' };

  it('lapses on event:<id> after the CHECK_IN and before finalizeOpenRentalClose; body unchanged', async () => {
    const res = await webCheckIn(post('/api/rentals/check-in', body));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.lapsePreOpen).toHaveBeenCalledTimes(1);
    expect(m.lapsePreOpen).toHaveBeenCalledWith({ plate: 'SBB2B', ref: 'event:41', actor: WEB_ACTOR });
    expect(first(m.lapsePreOpen)).toBeGreaterThan(first(m.recordRentalEvent));
    expect(first(m.lapsePreOpen)).toBeLessThan(first(m.finalizeOpenRentalClose));
    expect(m.finalizeOpenRentalClose).toHaveBeenCalledWith(expect.objectContaining({ vehicleNumber: 'SBB2B', openRentalJobId: 'job-7' }));
  });

  it('a rejected lapse is logged and the check-in still answers 201 unchanged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.lapsePreOpen.mockRejectedValue(new Error('boom'));
    const res = await webCheckIn(post('/api/rentals/check-in', body));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('pre-open lapse failed'), expect.any(Error));
    expect(m.finalizeOpenRentalClose).toHaveBeenCalled();
  });

  it('flag off: no pre-open pool call, same 201 body', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    useRealLapse();
    const res = await webCheckIn(post('/api/rentals/check-in', body));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(await m.lapsePreOpen.mock.results[0].value).toEqual({ lapsed: false });
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('no lapse when the check-in fails before the event is recorded', async () => {
    m.findUnique.mockResolvedValue(null);
    expect((await webCheckIn(post('/api/rentals/check-in', body))).status).toBe(404);
    expect(m.lapsePreOpen).not.toHaveBeenCalled();
  });
});

describe('POST /api/mobile/rentals/check-in — pre-open lapse', () => {
  const body = { vehicleNumber: 'SBB2B', detailingJobId: 'job-7' };

  it('lapses on event:<id> after the CHECK_IN and before finalizeOpenRentalClose; body unchanged', async () => {
    const res = await mobileCheckIn(post('/api/mobile/rentals/check-in', body));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.lapsePreOpen).toHaveBeenCalledWith({ plate: 'SBB2B', ref: 'event:41', actor: MOBILE_ACTOR });
    expect(first(m.lapsePreOpen)).toBeGreaterThan(first(m.recordRentalEvent));
    expect(first(m.lapsePreOpen)).toBeLessThan(first(m.finalizeOpenRentalClose));
  });

  it('a rejected lapse is logged and the check-in still answers 200 unchanged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.lapsePreOpen.mockRejectedValue(new Error('boom'));
    const res = await mobileCheckIn(post('/api/mobile/rentals/check-in', body));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('pre-open lapse failed'), expect.any(Error));
  });

  it('flag off: no pre-open pool call, same 200 body', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    useRealLapse();
    const res = await mobileCheckIn(post('/api/mobile/rentals/check-in', body));
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
  });
});

describe('POST /api/rentals/pickup and /api/mobile/rentals/pickup — pre-open lapse (Q1)', () => {
  const body = { vehicleNumber: 'SBB2B', customerCode: 'C001' };

  it('web: lapses on event:<id> after the PICKUP; 201 body unchanged', async () => {
    const res = await webPickup(post('/api/rentals/pickup', body));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.lapsePreOpen).toHaveBeenCalledWith({ plate: 'SBB2B', ref: 'event:41', actor: WEB_ACTOR });
    expect(first(m.lapsePreOpen)).toBeGreaterThan(first(m.recordRentalEvent));
  });

  it('mobile: lapses on event:<id> after the PICKUP; 201 body unchanged', async () => {
    const res = await mobilePickup(post('/api/mobile/rentals/pickup', body));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.lapsePreOpen).toHaveBeenCalledWith({ plate: 'SBB2B', ref: 'event:41', actor: MOBILE_ACTOR });
  });

  it('a rejected lapse is logged and the pickup still answers 201 unchanged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.lapsePreOpen.mockRejectedValue(new Error('boom'));
    const res = await mobilePickup(post('/api/mobile/rentals/pickup', body));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('pre-open lapse failed'), expect.any(Error));
  });

  it('flag off: no pre-open pool call on either route', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    useRealLapse();
    m.recordRentalEvent.mockReset().mockResolvedValue(41);
    expect(await (await webPickup(post('/api/rentals/pickup', body))).json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(await (await mobilePickup(post('/api/mobile/rentals/pickup', body))).json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
  });
});

describe('POST /api/rentals/exchange and /api/mobile/rentals/exchange — EXCHANGE_IN lapse (Q1)', () => {
  const body = { outgoingVehicle: 'SBA1A', incomingVehicle: 'SBB2B' };

  it('web: lapses the OUTGOING plate on its EXCHANGE_IN event; body keys unchanged', async () => {
    const res = await webExchange(post('/api/rentals/exchange', body));
    expect(res.status).toBe(201);
    expect(Object.keys(await res.json())).toEqual(['success', 'data']);
    expect(m.lapsePreOpen).toHaveBeenCalledTimes(1);
    expect(m.lapsePreOpen).toHaveBeenCalledWith({ plate: 'SBA1A', ref: 'event:41', actor: WEB_ACTOR });
    expect(first(m.lapsePreOpen)).toBeGreaterThan(m.recordRentalEvent.mock.invocationCallOrder[1]);
  });

  it('mobile: lapses the OUTGOING plate on its EXCHANGE_IN event; body keys unchanged', async () => {
    const res = await mobileExchange(post('/api/mobile/rentals/exchange', body));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(Object.keys(json)).toEqual(['success', 'data']);
    expect(Object.keys(json.data).sort()).toEqual(['exchangeRef']);
    expect(m.lapsePreOpen).toHaveBeenCalledWith({ plate: 'SBA1A', ref: 'event:41', actor: MOBILE_ACTOR });
  });

  it('a rejected lapse is logged and the exchange still answers 201', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.lapsePreOpen.mockRejectedValue(new Error('boom'));
    const res = await webExchange(post('/api/rentals/exchange', body));
    expect(res.status).toBe(201);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('pre-open lapse failed'), expect.any(Error));
  });

  it('flag off: no pre-open pool call on either route', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    useRealLapse();
    m.recordRentalEvent.mockReset().mockResolvedValue(41);
    expect((await webExchange(post('/api/rentals/exchange', body))).status).toBe(201);
    expect((await mobileExchange(post('/api/mobile/rentals/exchange', body))).status).toBe(201);
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
  });
});
