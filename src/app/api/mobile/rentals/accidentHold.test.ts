import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const m = vi.hoisted(() => ({
  mobileUser: vi.fn(),
  resolveWebUserId: vi.fn(),
  findUnique: vi.fn(),
  recordRentalEvent: vi.fn(),
  changeVehicleStatus: vi.fn(),
  getReadPool: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.mobileUser }));
vi.mock('@/lib/mobile/resolveWebUserId', () => ({ resolveWebUserId: m.resolveWebUserId }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool, getPool: vi.fn(), sql: {} }));
vi.mock('@/server/db', () => ({ db: { vehicle: { findUnique: m.findUnique } } }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.changeVehicleStatus }));
vi.mock('@/server/rentalEvents', () => ({ recordRentalEvent: m.recordRentalEvent }));
vi.mock('@/server/voucherIssue', () => ({ issueVoucher: vi.fn() }));
vi.mock('@/server/accidents/bookingHold', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/accidents/bookingHold')>();
  return { ...actual, guardMobileBooking: vi.fn(actual.guardMobileBooking) };
});

import { guardMobileBooking } from '@/server/accidents/bookingHold';
import { POST as checkOut } from './check-out/route';
import { POST as exchange } from './exchange/route';

const HOLD = { level: 'WARN', plate: 'SBB2B', caseId: 'c1', incidentNo: 'ACC-2026-00001', status: 'REPORTED', severity: 'MINOR' } as const;
const BLOCKED = () => ({
  ok: false as const,
  response: NextResponse.json({ success: false, code: 'ACCIDENT_HOLD', incidentNo: 'ACC-2026-00001', canOverride: false }, { status: 409 }),
});
const post = (path: string, body: unknown) =>
  new NextRequest(`http://x/api/mobile/rentals/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  m.mobileUser.mockResolvedValue({ id: 'mu1', email: 'ccr@x' });
  m.resolveWebUserId.mockResolvedValue(9);
  m.findUnique.mockImplementation(async ({ where }: { where: { vehicleNumber: string } }) => ({ id: `v-${where.vehicleNumber}` }));
  m.recordRentalEvent.mockResolvedValue(41);
  m.changeVehicleStatus.mockResolvedValue(undefined);
});

describe('POST /api/mobile/rentals/check-out — accident booking guard', () => {
  it('flag off: inert — same body, no accident read', async () => {
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(await vi.mocked(guardMobileBooking).mock.results[0].value).toEqual({ ok: true, hold: null, override: null });
  });

  it('guards the vehicle being handed out', async () => {
    await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect(guardMobileBooking).toHaveBeenCalledWith(['SBB2B']);
  });

  it('BLOCK: 409 passed through, no rental event', async () => {
    vi.mocked(guardMobileBooking).mockResolvedValueOnce(BLOCKED());
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'ACCIDENT_HOLD', canOverride: false });
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
  });

  it('WARN: records the check-out and reports the hold', async () => {
    vi.mocked(guardMobileBooking).mockResolvedValueOnce({ ok: true, hold: HOLD, override: null });
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect((await res.json()).accidentHold).toEqual(HOLD);
    expect(m.recordRentalEvent).toHaveBeenCalled();
  });
});

describe('POST /api/mobile/rentals/exchange — accident booking guard', () => {
  const body = { outgoingVehicle: 'SBA1A', incomingVehicle: 'SBB2B' };

  it('flag off: inert — same body keys, no accident read', async () => {
    const res = await exchange(post('exchange', body));
    expect(res.status).toBe(201);
    expect(Object.keys(await res.json())).toEqual(['success', 'data']);
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('guards only the incoming vehicle', async () => {
    await exchange(post('exchange', body));
    expect(guardMobileBooking).toHaveBeenCalledWith(['SBB2B']);
  });

  it('BLOCK: 409 before either rental event', async () => {
    vi.mocked(guardMobileBooking).mockResolvedValueOnce(BLOCKED());
    expect((await exchange(post('exchange', body))).status).toBe(409);
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
  });

  it('WARN: records the exchange and reports the hold', async () => {
    vi.mocked(guardMobileBooking).mockResolvedValueOnce({ ok: true, hold: HOLD, override: null });
    expect((await (await exchange(post('exchange', body))).json()).accidentHold).toEqual(HOLD);
  });
});
