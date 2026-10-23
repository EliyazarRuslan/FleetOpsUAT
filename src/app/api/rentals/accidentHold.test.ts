import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const m = vi.hoisted(() => ({
  requireModuleAction: vi.fn(),
  findUnique: vi.fn(),
  recordRentalEvent: vi.fn(),
  changeVehicleStatus: vi.fn(),
  getReadPool: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ AuthError: class AuthError extends Error { constructor(msg: string, public status = 403) { super(msg); } } }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool, getPool: vi.fn(), sql: {} }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/db', () => ({ db: { vehicle: { findUnique: m.findUnique } } }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.changeVehicleStatus }));
vi.mock('@/server/rentalEvents', () => ({ recordRentalEvent: m.recordRentalEvent }));
vi.mock('@/server/voucherIssue', () => ({ issueVoucher: vi.fn() }));
vi.mock('@/server/audit', () => ({ logActionAudit: vi.fn(async () => {}) }));
vi.mock('@/server/accidents/bookingHold', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/accidents/bookingHold')>();
  return { ...actual, guardBooking: vi.fn(actual.guardBooking), recordBookingOverride: vi.fn(async () => null) };
});

import { guardBooking, recordBookingOverride } from '@/server/accidents/bookingHold';
import { POST as checkOut } from './check-out/route';
import { POST as exchange } from './exchange/route';

const USER = { userId: 4, email: 'cce@x', role: 'cce', roles: ['cce'] };
const HOLD = { level: 'WARN', plate: 'SBB2B', caseId: 'c1', incidentNo: 'ACC-2026-00001', status: 'REPORTED', severity: 'MINOR' } as const;
const BLOCKED = () => ({ ok: false as const, response: NextResponse.json({ success: false, code: 'ACCIDENT_HOLD' }, { status: 409 }) });
const post = (path: string, body: unknown) =>
  new NextRequest(`http://x/api/rentals/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  m.requireModuleAction.mockResolvedValue(USER);
  m.findUnique.mockImplementation(async ({ where }: { where: { vehicleNumber: string } }) => ({ id: `v-${where.vehicleNumber}` }));
  m.recordRentalEvent.mockResolvedValueOnce(41).mockResolvedValueOnce(42);
  m.changeVehicleStatus.mockResolvedValue(undefined);
});

describe('POST /api/rentals/check-out — accident booking guard', () => {
  it('flag off: inert — same body, no accident read', async () => {
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { eventId: 41 } });
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(await vi.mocked(guardBooking).mock.results[0].value).toEqual({ ok: true, hold: null, override: null });
  });

  it('guards the vehicle being handed out, with the override from the body', async () => {
    const override = { reason: 'Manager approved, minor dent' };
    await checkOut(post('check-out', { vehicleNumber: 'SBB2B', accidentHoldOverride: override }));
    expect(guardBooking).toHaveBeenCalledWith(USER, ['SBB2B'], override);
  });

  it('BLOCK: 409, no rental event, no status change', async () => {
    vi.mocked(guardBooking).mockResolvedValueOnce(BLOCKED());
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect(res.status).toBe(409);
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
    expect(m.changeVehicleStatus).not.toHaveBeenCalled();
  });

  it('WARN / override: audits BEFORE the hand-out is recorded, then checks out and reports the hold', async () => {
    const guard = { ok: true as const, hold: HOLD, override: null };
    vi.mocked(guardBooking).mockResolvedValueOnce(guard);
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B', bookingId: 'BK-9' }));
    expect((await res.json()).accidentHold).toEqual(HOLD);
    expect(recordBookingOverride).toHaveBeenCalledWith(guard, USER, { where: 'Rental check-out', ref: 'booking BK-9' });
    expect(vi.mocked(recordBookingOverride).mock.invocationCallOrder[0]).toBeLessThan(m.recordRentalEvent.mock.invocationCallOrder[0]);
  });

  it('an override whose audit cannot be written fails the check-out before any write', async () => {
    vi.mocked(guardBooking).mockResolvedValueOnce({ ok: true, hold: HOLD, override: { reason: 'Manager approved, minor dent', holds: [HOLD] } });
    vi.mocked(recordBookingOverride).mockResolvedValueOnce(NextResponse.json({ success: false, code: 'OVERRIDE_AUDIT_FAILED' }, { status: 503 }));
    const res = await checkOut(post('check-out', { vehicleNumber: 'SBB2B' }));
    expect(res.status).toBe(503);
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
    expect(m.changeVehicleStatus).not.toHaveBeenCalled();
  });
});

describe('POST /api/rentals/exchange — accident booking guard', () => {
  const body = { outgoingVehicle: 'SBA1A', incomingVehicle: 'SBB2B' };

  it('flag off: inert — same body, no accident read', async () => {
    const res = await exchange(post('exchange', body));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(Object.keys(json)).toEqual(['success', 'data']);
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('guards only the incoming vehicle (the outgoing one is coming back)', async () => {
    await exchange(post('exchange', body));
    expect(guardBooking).toHaveBeenCalledWith(USER, ['SBB2B'], undefined);
  });

  it('BLOCK: 409 before either rental event', async () => {
    vi.mocked(guardBooking).mockResolvedValueOnce(BLOCKED());
    const res = await exchange(post('exchange', body));
    expect(res.status).toBe(409);
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
  });

  it('WARN / override: records the exchange, reports the hold, audits with the exchange ref', async () => {
    const guard = { ok: true as const, hold: HOLD, override: null };
    vi.mocked(guardBooking).mockResolvedValueOnce(guard);
    const res = await exchange(post('exchange', body));
    const json = await res.json();
    expect(json.accidentHold).toEqual(HOLD);
    expect(recordBookingOverride).toHaveBeenCalledWith(guard, USER, { where: 'Rental exchange', ref: json.data.exchangeRef });
    expect(vi.mocked(recordBookingOverride).mock.invocationCallOrder[0]).toBeLessThan(m.recordRentalEvent.mock.invocationCallOrder[0]);
  });

  it('an override whose audit cannot be written fails the exchange before either event', async () => {
    vi.mocked(guardBooking).mockResolvedValueOnce({ ok: true, hold: HOLD, override: { reason: 'Manager approved, minor dent', holds: [HOLD] } });
    vi.mocked(recordBookingOverride).mockResolvedValueOnce(NextResponse.json({ success: false, code: 'OVERRIDE_AUDIT_FAILED' }, { status: 503 }));
    expect((await exchange(post('exchange', body))).status).toBe(503);
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
  });
});
