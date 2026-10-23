import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  filterEditableFields: vi.fn(),
  canEditField: vi.fn(),
  syncDetailingToWorkshop: vi.fn(),
  pushDetailingAdded: vi.fn(),
  logPatchAudit: vi.fn(),
  logActionAudit: vi.fn(),
  requirePrincipalAction: vi.fn(),
  sgMinutesOfDay: vi.fn(),
  recordFailedVisit: vi.fn(),
  ensureLaneRankColumn: vi.fn(async () => true),
  autoTagAfterSave: vi.fn(async () => {}),
  releaseToVendor: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.getUserFromRequest,
  AuthError: class AuthError extends Error {
    constructor(message: string, public status: number) { super(message); }
  },
}));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { VarChar: () => 'VarChar', NVarChar: Object.assign(() => 'NVarChar', { toString: () => 'NVarChar' }), Int: 'Int' },
}));
vi.mock('@/server/audit', () => ({ logPatchAudit: m.logPatchAudit, logActionAudit: m.logActionAudit }));
vi.mock('@/server/accessControl', () => ({ requirePrincipalAction: m.requirePrincipalAction }));
vi.mock('@/server/claims/failedVisitClaim', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/claims/failedVisitClaim')>()),
  recordFailedVisit: m.recordFailedVisit,
}));
vi.mock('@/lib/sgTime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/sgTime')>();
  m.sgMinutesOfDay.mockImplementation(actual.sgMinutesOfDay);
  return { ...actual, sgMinutesOfDay: m.sgMinutesOfDay };
});
vi.mock('@/server/fieldPermissions', () => ({
  filterEditableFields: m.filterEditableFields,
  canEditField: m.canEditField,
  canViewModule: vi.fn(async () => true),
  canCreateInModule: vi.fn(async () => true),
}));
vi.mock('@/server/detailing/laneRankColumn', () => ({
  ensureLaneRankColumn: m.ensureLaneRankColumn,
  laneRankColumnKnown: () => true,
}));
vi.mock('@/server/claims/earlyJobTagging', () => ({ autoTagAfterSave: m.autoTagAfterSave }));
vi.mock('@/server/sync/detailingToWorkshop', () => ({ syncDetailingToWorkshop: m.syncDetailingToWorkshop }));
vi.mock('@/server/vendorPortal/release', () => ({ releaseToVendor: m.releaseToVendor }));
vi.mock('@/server/accidents/bookingHold', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/accidents/bookingHold')>();
  return {
    ...actual,
    guardBooking: vi.fn(actual.guardBooking),
    recordBookingOverride: vi.fn(async () => {}),
  };
});
vi.mock('@/server/events', () => ({
  pushDetailingAdded: m.pushDetailingAdded,
  pushBreakdownNew: vi.fn(),
  pushRunnerUpdate: vi.fn(),
}));

import { NextResponse } from 'next/server';
import { POST } from './route';
import { guardBooking, recordBookingOverride } from '@/server/accidents/bookingHold';

function recordingPool(rowsList: unknown[][] = []) {
  let i = 0;
  const queries: string[] = [];
  return {
    queries,
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async (q: string) => { queries.push(q); return { recordset: rowsList[i++] || [] }; }),
      };
      return c;
    }),
  };
}

const postReq = (body: unknown) => new NextRequest('http://localhost/api/detailing', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const HAPPY = () => recordingPool([[], [{ cnt: 0 }], [{ next_order: 1 }], []]);
const USER = { userId: 1, email: 'u@x.com', role: 'manager' };
const WARN_HOLD = { level: 'WARN', plate: 'SBA1234X', caseId: 'c1', incidentNo: 'ACC-2026-00001', status: 'REPORTED', severity: 'MINOR' } as const;

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  m.getUserFromRequest.mockResolvedValue(USER);
});

describe('POST /api/detailing — accident booking guard', () => {
  it('flag off: consulted but inert — no accident read, same 201 body', async () => {
    const pool = HAPPY();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(postReq({ date: '2099-01-01', timeSlot: 'OPEN_RENTAL', vehicleNumber: 'SBA1234X' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).not.toHaveProperty('accidentHold');
    expect(Object.keys(body)).toEqual(['success', 'data']);
    expect(pool.queries.some((q) => q.includes('fc_accident_cases'))).toBe(false);
    expect(await vi.mocked(guardBooking).mock.results[0].value).toEqual({ ok: true, hold: null, override: null });
  });

  it('guards only the dispatched plates: an Open Rental vehicle, with the override from the body', async () => {
    m.getPool.mockResolvedValue(HAPPY());
    const override = { reason: 'Manager approved, minor dent' };
    await POST(postReq({ date: '2099-01-01', timeSlot: 'OPEN_RENTAL', vehicleNumber: 'SBA1234X', accidentHoldOverride: override }));
    expect(guardBooking).toHaveBeenCalledWith(USER, ['SBA1234X'], override);
  });

  it('a servicing job guards nothing (the customer\'s own car is coming in)', async () => {
    m.getPool.mockResolvedValue(HAPPY());
    await POST(postReq({ date: '2099-01-01', timeSlot: '0930', vehicleNumber: 'SBA1234X' }));
    expect(guardBooking).toHaveBeenCalledWith(USER, [], undefined);
  });

  it('BLOCK: returns the 409 before any insert', async () => {
    const pool = recordingPool([[]]);
    m.getPool.mockResolvedValue(pool);
    vi.mocked(guardBooking).mockResolvedValueOnce({
      ok: false, response: NextResponse.json({ success: false, code: 'ACCIDENT_HOLD' }, { status: 409 }),
    });
    const res = await POST(postReq({ date: '2099-01-01', timeSlot: 'OPEN_RENTAL', vehicleNumber: 'SBA1234X' }));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('ACCIDENT_HOLD');
    expect(pool.queries.some((q) => q.includes('INSERT INTO fc_detailing_jobs'))).toBe(false);
    expect(recordBookingOverride).not.toHaveBeenCalled();
  });

  it('WARN / override: creates the job, reports the hold and audits the override with the job id', async () => {
    m.getPool.mockResolvedValue(HAPPY());
    const guard = { ok: true as const, hold: WARN_HOLD, override: null };
    vi.mocked(guardBooking).mockResolvedValueOnce(guard);
    const res = await POST(postReq({ date: '2099-01-01', timeSlot: 'OPEN_RENTAL', vehicleNumber: 'SBA1234X' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.accidentHold).toEqual(WARN_HOLD);
    expect(recordBookingOverride).toHaveBeenCalledWith(guard, USER, { where: 'Command Center job', ref: body.data.id });
  });
});
