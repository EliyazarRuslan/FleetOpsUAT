import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    AuthError,
    getUserFromRequest: vi.fn(),
    requireRole: vi.fn(),
    getReadPool: vi.fn(),
    getPool: vi.fn(),
    logPatchAudit: vi.fn(),
    changeVehicleStatus: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.requireRole,
  AuthError: m.AuthError,
}));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: {
    VarChar: Object.assign(() => 'VarChar', {}),
    NVarChar: Object.assign(() => 'NVarChar', {}),
    Int: 'Int',
    Date: 'Date',
    MAX: 'MAX',
  },
}));
vi.mock('@/server/db', () => ({ db: {} }));
vi.mock('@/server/audit', () => ({ logPatchAudit: m.logPatchAudit }));
vi.mock('@/server/fieldPermissions', () => ({
  filterEditableFields: vi.fn(async (_r: unknown, _m: unknown, fields: Record<string, string>) => ({ allowed: fields, denied: [] })),
  canViewModule: vi.fn(async () => true),
  canCreateInModule: vi.fn(async () => true),
}));
// Access Control v2 helpers gate the same way requireRole did (AuthError
// 401/403), so the existing scenarios drive them through the same mock.
vi.mock('@/server/accessControl', () => ({
  requireModuleView: (req: unknown) => m.requireRole(req, []),
  requireModuleCreate: (req: unknown) => m.requireRole(req, []),
  requireModuleAction: (req: unknown) => m.requireRole(req, []),
}));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.changeVehicleStatus }));
vi.mock('@/server/replacements/chain', () => ({
  resolveRoot: vi.fn(),
  getOpenCoversOf: vi.fn(),
  closeCoverEvents: vi.fn(),
  reconcileCoverRow: vi.fn(),
  getActiveCover: vi.fn(),
  releasePreviousCover: vi.fn(),
  releaseOtherCovers: vi.fn(),
  recordAssignment: vi.fn(),
  releaseCoverEvents: vi.fn(),
}));
vi.mock('@/server/detailing/rentalState', () => ({
  findRentalLaneJobsByCover: vi.fn(async () => []),
  recordRentalStateFlip: vi.fn(async () => {}),
}));

vi.mock('@/server/accidents/bookingHold', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/accidents/bookingHold')>();
  return { ...actual, guardBooking: vi.fn(actual.guardBooking), recordBookingOverride: vi.fn(async () => null) };
});

import { NextResponse } from 'next/server';
import * as chain from '@/server/replacements/chain';
import { guardBooking, recordBookingOverride } from '@/server/accidents/bookingHold';
import { PATCH } from './route';


function makePool(rowsList: unknown[][] = []) {
  let i = 0;
  return {
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async () => ({ recordset: rowsList[i++] || [] })),
      };
      return c;
    }),
  };
}

function patchReq(body: Record<string, unknown>) {
  return new NextRequest('http://x/api/fleet/replacements', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

const USER = { email: 'cce@x', userId: 'u1', role: 'cce', roles: ['cce'] };
const HOLD = { level: 'WARN', plate: 'SGZ9Z', caseId: 'c1', incidentNo: 'ACC-2026-00001', status: 'REPORTED', severity: 'MINOR' } as const;
const sqlsOf = (pool: ReturnType<typeof makePool>) =>
  pool.request.mock.results.map((r) => (r.value.query.mock.calls[0]?.[0] as string) ?? '');

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  m.getUserFromRequest.mockResolvedValue(USER);
  m.logPatchAudit.mockResolvedValue(undefined);
  vi.mocked(chain.resolveRoot).mockResolvedValue({ kind: 'root', root: 'SGB2B' });
  vi.mocked(chain.getActiveCover).mockResolvedValue(null);
  vi.mocked(chain.getOpenCoversOf).mockResolvedValue([]);
});

describe('PATCH /api/fleet/replacements — accident booking guard', () => {
  it('flag off: inert — same body, no accident read', async () => {
    const pool = makePool([[{ vehicle: 'SGZ9Z' }], [], [{ vehicle: 'SGZ9Z' }], [{ make_model: 'Hiace', car_park_location: null }]]);
    m.getPool.mockResolvedValue(pool);
    const res = await PATCH(patchReq({ id: 'p1', replacementFor: 'SGB2B', reasonCode: 'BREAKDOWN' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { id: 'p1', coverMode: 'none', root: 'SGB2B' } });
    expect(sqlsOf(pool).some((q) => q.includes('fc_accident_cases'))).toBe(false);
    expect(await vi.mocked(guardBooking).mock.results[0].value).toEqual({ ok: true, hold: null, override: null });
  });

  it('a non-assign edit (no replacementFor) never consults the guard', async () => {
    m.getPool.mockResolvedValue(makePool([[]]));
    await PATCH(patchReq({ id: 'p1', remarks: 'note' }));
    expect(guardBooking).not.toHaveBeenCalled();
  });

  it('guards the pool vehicle going out, with the override from the body', async () => {
    m.getPool.mockResolvedValue(makePool([[{ vehicle: 'sgz9z' }], [], [{ vehicle: 'SGZ9Z' }], []]));
    const override = { reason: 'Manager approved, minor dent' };
    await PATCH(patchReq({ id: 'p1', replacementFor: 'SGB2B', accidentHoldOverride: override }));
    expect(guardBooking).toHaveBeenCalledWith(USER, ['SGZ9Z'], override);
  });

  it('BLOCK: 409 before any write or chain hop', async () => {
    const pool = makePool([[{ vehicle: 'SGZ9Z' }]]);
    m.getPool.mockResolvedValue(pool);
    vi.mocked(guardBooking).mockResolvedValueOnce({
      ok: false, response: NextResponse.json({ success: false, code: 'ACCIDENT_HOLD' }, { status: 409 }),
    });
    const res = await PATCH(patchReq({ id: 'p1', replacementFor: 'SGB2B' }));
    expect(res.status).toBe(409);
    expect(sqlsOf(pool).some((q) => /UPDATE/.test(q))).toBe(false);
    expect(chain.recordAssignment).not.toHaveBeenCalled();
  });

  it('WARN / override: assigns, reports the hold, audits against the root', async () => {
    m.getPool.mockResolvedValue(makePool([[{ vehicle: 'SGZ9Z' }], [], [{ vehicle: 'SGZ9Z' }], []]));
    const guard = { ok: true as const, hold: HOLD, override: null };
    vi.mocked(guardBooking).mockResolvedValueOnce(guard);
    const res = await PATCH(patchReq({ id: 'p1', replacementFor: 'SGB2B' }));
    expect((await res.json()).accidentHold).toEqual(HOLD);
    expect(recordBookingOverride).toHaveBeenCalledWith(guard, USER, { where: 'Replacement assign (pool)', ref: 'cover for SGB2B' });
  });

  it('an override whose audit cannot be written fails the assign before any write', async () => {
    const pool = makePool([[{ vehicle: 'SGZ9Z' }], [], [{ vehicle: 'SGZ9Z' }], []]);
    m.getPool.mockResolvedValue(pool);
    vi.mocked(guardBooking).mockResolvedValueOnce({ ok: true as const, hold: HOLD, override: { reason: 'Manager approved, minor dent', holds: [HOLD] } });
    vi.mocked(recordBookingOverride).mockResolvedValueOnce(NextResponse.json({ success: false, code: 'OVERRIDE_AUDIT_FAILED' }, { status: 503 }));
    expect((await PATCH(patchReq({ id: 'p1', replacementFor: 'SGB2B' }))).status).toBe(503);
    expect(sqlsOf(pool).some((q) => /UPDATE/.test(q))).toBe(false);
    expect(chain.recordAssignment).not.toHaveBeenCalled();
  });
});
