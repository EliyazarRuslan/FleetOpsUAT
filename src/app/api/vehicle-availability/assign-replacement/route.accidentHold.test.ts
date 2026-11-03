import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  requireModuleAction: vi.fn(),
  getPool: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ AuthError: class extends Error { status = 403; } }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int' },
}));
vi.mock('@/lib/sgTime', () => ({ todaySg: () => '2026-09-28' }));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn(async () => {}) }));
vi.mock('@/server/db', () => ({ db: { vehicle: { findUnique: vi.fn(async () => null) } } }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: vi.fn() }));
vi.mock('@/server/detailing/rentalState', () => ({
  findRentalLaneJobsByCover: vi.fn(async () => []),
  recordRentalStateFlip: vi.fn(async () => {}),
}));
vi.mock('@/server/replacements/chain', () => ({
  resolveRoot: vi.fn(),
  getOpenCoversOf: vi.fn(),
  getActiveCover: vi.fn(),
  releasePreviousCover: vi.fn(),
  releaseOtherCovers: vi.fn(),
  recordAssignment: vi.fn(),
  closeCoverEvents: vi.fn(),
  reconcileCoverRow: vi.fn(),
}));

vi.mock('@/server/accidents/bookingHold', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/accidents/bookingHold')>();
  return { ...actual, guardBooking: vi.fn(actual.guardBooking), recordBookingOverride: vi.fn(async () => null) };
});

import { NextResponse } from 'next/server';
import * as chain from '@/server/replacements/chain';
import { guardBooking, recordBookingOverride } from '@/server/accidents/bookingHold';
import { POST } from './route';


function makePool(rowsList: unknown[][] = []) {
  let i = 0;
  const queries: string[] = [];
  const pool = {
    queries,
    request: vi.fn(() => {
      const c = {
        input: vi.fn(() => c),
        query: vi.fn(async (sqlText: string) => {
          queries.push(sqlText);
          return { recordset: rowsList[i++] || [], rowsAffected: [1] };
        }),
      };
      return c;
    }),
  };
  return pool;
}
const req = (body: unknown) =>
  new NextRequest('http://x/api/vehicle-availability/assign-replacement', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
const row = (vehicle_no: string, status: string) => [{ vehicle_no, status, make_model: null, location: null }];

const USER = { email: 'cce@x', userId: 'u1', roles: ['cce'] };
const HOLD = { level: 'WARN', plate: 'SGZ9Z', caseId: 'c1', incidentNo: 'ACC-2026-00001', status: 'REPORTED', severity: 'MINOR' } as const;

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  m.requireModuleAction.mockResolvedValue(USER);
  vi.mocked(chain.resolveRoot).mockResolvedValue({ kind: 'root', root: 'SGB2B' });
  vi.mocked(chain.getActiveCover).mockResolvedValue(null);
  vi.mocked(chain.getOpenCoversOf).mockResolvedValue([]);
});

describe('POST assign-replacement — accident booking guard', () => {
  it('flag off: inert — same body, no accident read', async () => {
    const pool = makePool([row('SGZ9Z', 'Available'), [{ customer_name: 'ABC' }], [], [], []]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({ id: 5, replacementFor: 'SGB2B' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { coverMode: 'none', root: 'SGB2B' } });
    expect(pool.queries.some((q) => q.includes('fc_accident_cases'))).toBe(false);
    expect(await vi.mocked(guardBooking).mock.results[0].value).toEqual({ ok: true, hold: null, override: null });
  });

  it('guards the availability vehicle going out, with the override from the body', async () => {
    m.getPool.mockResolvedValue(makePool([row('sgz9z ', 'Available'), [{ customer_name: 'ABC' }], [], [], []]));
    const override = { reason: 'Manager approved, minor dent' };
    await POST(req({ id: 5, replacementFor: 'SGB2B', accidentHoldOverride: override }));
    expect(guardBooking).toHaveBeenCalledWith(USER, ['SGZ9Z'], override);
  });

  it('BLOCK: 409 before any write or chain hop', async () => {
    const pool = makePool([row('SGZ9Z', 'Available')]);
    m.getPool.mockResolvedValue(pool);
    vi.mocked(guardBooking).mockResolvedValueOnce({
      ok: false, response: NextResponse.json({ success: false, code: 'ACCIDENT_HOLD' }, { status: 409 }),
    });
    const res = await POST(req({ id: 5, replacementFor: 'SGB2B' }));
    expect(res.status).toBe(409);
    expect(pool.queries.some((q) => /UPDATE/.test(q))).toBe(false);
    expect(chain.recordAssignment).not.toHaveBeenCalled();
  });

  it('WARN / override: assigns, reports the hold, audits the override against the root', async () => {
    m.getPool.mockResolvedValue(makePool([row('SGZ9Z', 'Available'), [{ customer_name: 'ABC' }], [], [], []]));
    const guard = { ok: true as const, hold: HOLD, override: null };
    vi.mocked(guardBooking).mockResolvedValueOnce(guard);
    const res = await POST(req({ id: 5, replacementFor: 'SGB2B' }));
    expect((await res.json()).accidentHold).toEqual(HOLD);
    expect(recordBookingOverride).toHaveBeenCalledWith(guard, USER, { where: 'Replacement assign (availability)', ref: 'cover for SGB2B' });
  });

  it('an override whose audit cannot be written fails the assign before any write', async () => {
    const pool = makePool([row('SGZ9Z', 'Available'), [{ customer_name: 'ABC' }], [], [], []]);
    m.getPool.mockResolvedValue(pool);
    vi.mocked(guardBooking).mockResolvedValueOnce({ ok: true as const, hold: HOLD, override: { reason: 'Manager approved, minor dent', holds: [HOLD] } });
    vi.mocked(recordBookingOverride).mockResolvedValueOnce(NextResponse.json({ success: false, code: 'OVERRIDE_AUDIT_FAILED' }, { status: 503 }));
    expect((await POST(req({ id: 5, replacementFor: 'SGB2B' }))).status).toBe(503);
    expect(pool.queries.some((q) => /UPDATE/.test(q))).toBe(false);
    expect(chain.recordAssignment).not.toHaveBeenCalled();
  });
});
