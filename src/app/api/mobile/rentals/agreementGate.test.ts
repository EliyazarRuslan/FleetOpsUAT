// Rental-agreement gate on the phone's rentals-lane hand-out (D5/D13): the
// check-out is the handover there, so it waits for the customer's signature.
// Return (check-in) is never held.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  mobileUser: vi.fn(),
  resolveWebUserId: vi.fn(),
  findUnique: vi.fn(),
  recordRentalEvent: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  enabled: vi.fn(),
  blocks: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.mobileUser }));
vi.mock('@/lib/mobile/resolveWebUserId', () => ({ resolveWebUserId: m.resolveWebUserId }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool, getPool: m.getPool, sql: {} }));
vi.mock('@/server/db', () => ({ db: { vehicle: { findUnique: m.findUnique } } }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: vi.fn() }));
vi.mock('@/server/rentalEvents', () => ({ recordRentalEvent: m.recordRentalEvent }));
vi.mock('@/server/voucherIssue', () => ({ issueVoucher: vi.fn() }));
vi.mock('@/lib/agreementSigning/flag', () => ({ agreementSigningEnabled: m.enabled }));
vi.mock('@/server/agreementSigning/deliveredGate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/agreementSigning/deliveredGate')>();
  return { ...actual, signingBlocksHandOut: m.blocks };
});

import { POST as checkOut } from './check-out/route';

const POOL = { pool: true };
const post = (body: unknown) =>
  new NextRequest('http://x/api/mobile/rentals/check-out', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  m.mobileUser.mockResolvedValue({ id: 'mu1', email: 'ccr@x', fullName: 'Ccr One' });
  m.resolveWebUserId.mockResolvedValue(9);
  m.findUnique.mockResolvedValue({ id: 'v1' });
  m.recordRentalEvent.mockResolvedValue(41);
  m.getReadPool.mockResolvedValue(POOL);
  m.enabled.mockReturnValue(true);
  m.blocks.mockResolvedValue(false);
});

describe('POST /api/mobile/rentals/check-out — rental agreement', () => {
  it('refuses the hand-out with the agreed 409 while the agreement awaits a signature', async () => {
    m.blocks.mockResolvedValue(true);
    const res = await checkOut(post({ vehicleNumber: 'SBB2B', bookingId: 'job-7' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false, error: 'Customer must sign the rental agreement.', code: 'AGREEMENT_SIGN_REQUIRED',
    });
    expect(m.blocks).toHaveBeenCalledWith(POOL, 'SBB2B');
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
  });

  it('holds a hand-out by plate even without a job id', async () => {
    m.blocks.mockResolvedValue(true);
    const res = await checkOut(post({ vehicleNumber: 'SBB2B' }));
    expect(res.status).toBe(409);
    expect(m.recordRentalEvent).not.toHaveBeenCalled();
  });

  it('records the hand-out once nothing awaits a signature', async () => {
    const res = await checkOut(post({ vehicleNumber: 'SBB2B', bookingId: 'job-7' }));
    expect(res.status).toBe(200);
    expect(m.recordRentalEvent).toHaveBeenCalledOnce();
  });

  it('never opens the pool when the feature is off', async () => {
    m.enabled.mockReturnValue(false);
    const res = await checkOut(post({ vehicleNumber: 'SBB2B' }));
    expect(res.status).toBe(200);
    expect(m.blocks).not.toHaveBeenCalled();
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('reads through the read pool, never the write pool', async () => {
    m.blocks.mockResolvedValue(true);
    await checkOut(post({ vehicleNumber: 'SBB2B' }));
    expect(m.blocks).toHaveBeenCalledWith(POOL, 'SBB2B');
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('an unknown vehicle is a 404 before any agreement question', async () => {
    m.findUnique.mockResolvedValue(null);
    const res = await checkOut(post({ vehicleNumber: 'NOPE1' }));
    expect(res.status).toBe(404);
    expect(m.blocks).not.toHaveBeenCalled();
  });

  it('never asks for a caller it cannot place', async () => {
    m.resolveWebUserId.mockResolvedValue(null);
    const res = await checkOut(post({ vehicleNumber: 'SBB2B' }));
    expect(res.status).toBe(400);
    expect(m.blocks).not.toHaveBeenCalled();
  });
});
