import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
  hasSchema: vi.fn(),
  requirePrincipalAction: vi.fn(),
  recordEvent: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
}));

const pool = {
  request: () => {
    const inputs: Record<string, unknown> = {};
    const r = {
      input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return r; },
      query: async (q: string) => { m.calls.push({ sql: q, inputs }); return { recordset: m.rows }; },
    };
    return r;
  },
};

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int' },
}));
vi.mock('./schema', () => ({ hasAccidentManagementSchema: m.hasSchema }));
vi.mock('./events', () => ({ recordEvent: m.recordEvent }));
vi.mock('./txn', () => ({ inAccidentTransaction: (work: (exec: () => unknown) => Promise<unknown>) => work(() => pool.request()) }));
vi.mock('@/server/accessControl', () => ({ requirePrincipalAction: m.requirePrincipalAction }));
vi.mock('@/lib/auth', () => ({ AuthError: class AuthError extends Error { constructor(msg: string, public status = 403) { super(msg); } } }));

import { AuthError } from '@/lib/auth';
import { guardBooking, guardMobileBooking, holdResponseExtra, recordBookingOverride, vehicleAccidentHold } from './bookingHold';

const USER = { userId: 7, email: 'mgr@x', role: 'manager', roles: ['manager'], branchId: null } as never;
const TOWED = { id: 'c1', incident_no: 'ACC-2026-00003', status: 'TOWED', severity: null, section: 'Active Backlog' };
const MINOR = { id: 'c2', incident_no: 'ACC-2026-00004', status: 'REPORTED', severity: 'MINOR', section: 'Active Backlog' };

beforeEach(() => {
  vi.clearAllMocks();
  m.rows = [];
  m.calls.length = 0;
  m.getReadPool.mockResolvedValue(pool);
  m.getPool.mockResolvedValue(pool);
  m.hasSchema.mockResolvedValue(true);
  m.requirePrincipalAction.mockResolvedValue(USER);
  m.recordEvent.mockResolvedValue(undefined);
  vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
});
afterEach(() => vi.unstubAllEnvs());

describe('vehicleAccidentHold', () => {
  it('flag off: NONE without touching the database', async () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', '');
    m.rows = [TOWED];
    expect((await vehicleAccidentHold('SBA1234A')).level).toBe('NONE');
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('schema missing: NONE, no case query', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect((await vehicleAccidentHold('SBA1234A')).level).toBe('NONE');
    expect(m.calls).toHaveLength(0);
  });

  it('one query matching the plate normalised on BOTH sides (a stored "SBA 1234-A" still holds)', async () => {
    m.rows = [TOWED];
    await vehicleAccidentHold('sba1234a');
    expect(m.calls[0].sql).toContain("UPPER(REPLACE(REPLACE(vehicle_number, ' ', ''), '-', '')) = @vn");
  });

  it('one query on the normalised plate, open incident or open legacy band only', async () => {
    m.rows = [TOWED];
    const hold = await vehicleAccidentHold(' sba 1234-a ');
    expect(hold).toEqual({
      level: 'BLOCK', plate: 'SBA1234A', caseId: 'c1', incidentNo: 'ACC-2026-00003', status: 'TOWED', severity: null,
    });
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].inputs.vn).toBe('SBA1234A');
    expect(m.calls[0].sql).toContain("status <> 'CLOSED'");
    expect(m.calls[0].sql).toContain('incident_no IS NULL AND section IN (@s0, @s1, @s2, @s3, @s4)');
    expect(m.calls[0].inputs.s0).toBe('Active Backlog');
  });

  it('blank plate: NONE, no query', async () => {
    expect((await vehicleAccidentHold('  ')).level).toBe('NONE');
    expect(m.calls).toHaveLength(0);
  });
});

describe('guardBooking', () => {
  it('flag off: always ok, no hold, no reads, override ignored', async () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', '');
    const g = await guardBooking(USER, ['SBA1234A'], { reason: 'x' });
    expect(g).toEqual({ ok: true, hold: null, override: null });
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(holdResponseExtra(g)).toEqual({});
  });

  it('no plates: ok', async () => {
    expect(await guardBooking(USER, [null, '', undefined], undefined)).toEqual({ ok: true, hold: null, override: null });
  });

  it('WARN: proceeds and reports the hold', async () => {
    m.rows = [MINOR];
    const g = await guardBooking(USER, ['SBA1234A'], undefined);
    expect(g).toMatchObject({ ok: true, hold: { level: 'WARN', incidentNo: 'ACC-2026-00004' }, override: null });
    expect(holdResponseExtra(g)).toEqual({ accidentHold: expect.objectContaining({ level: 'WARN' }) });
  });

  it('BLOCK without an override: 409 ACCIDENT_HOLD with the case and whether the caller may override', async () => {
    m.rows = [TOWED];
    const g = await guardBooking(USER, ['SBA1234A'], undefined);
    expect(g.ok).toBe(false);
    if (g.ok) return;
    expect(g.response.status).toBe(409);
    expect(await g.response.json()).toEqual({
      success: false,
      error: 'SBA1234A is on accident hold: case ACC-2026-00003 is Towed. Clear the case or ask a manager to override.',
      code: 'ACCIDENT_HOLD', plate: 'SBA1234A', caseId: 'c1', incidentNo: 'ACC-2026-00003', status: 'TOWED', severity: null,
      canOverride: true,
    });
  });

  it('BLOCK, caller lacks accidents:override-hold: canOverride false on the 409, 403 when they try anyway', async () => {
    m.rows = [TOWED];
    m.requirePrincipalAction.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    const g = await guardBooking(USER, ['SBA1234A'], undefined);
    if (g.ok) throw new Error('expected a block');
    expect((await g.response.json()).canOverride).toBe(false);
    const tried = await guardBooking(USER, ['SBA1234A'], { reason: 'Customer insists, vehicle drivable' });
    if (tried.ok) throw new Error('expected a block');
    expect(tried.response.status).toBe(403);
  });

  it('checks the override-hold action with the manager legacy fallback', async () => {
    m.rows = [TOWED];
    await guardBooking(USER, ['SBA1234A'], undefined);
    expect(m.requirePrincipalAction).toHaveBeenCalledWith(USER, 'accidents', 'override-hold', { legacyRoles: ['super_admin', 'manager'] });
  });

  it('BLOCK with a short reason: 400', async () => {
    m.rows = [TOWED];
    const g = await guardBooking(USER, ['SBA1234A'], { reason: 'ok' });
    if (g.ok) throw new Error('expected 400');
    expect(g.response.status).toBe(400);
  });

  it('BLOCK with a valid override: proceeds, carries the override for the audit event', async () => {
    m.rows = [TOWED];
    const g = await guardBooking(USER, ['SBA1234A'], { reason: '  Customer accepted the dent, drivable  ' });
    expect(g).toMatchObject({
      ok: true,
      hold: { level: 'BLOCK', caseId: 'c1' },
      override: { reason: 'Customer accepted the dent, drivable', holds: [expect.objectContaining({ caseId: 'c1' })] },
    });
  });

  it('dedupes plates after normalising', async () => {
    m.rows = [];
    await guardBooking(USER, ['SBA1234A', 'sba 1234a'], undefined);
    expect(m.calls.filter((c) => c.sql.includes('fc_accident_cases'))).toHaveLength(1);
  });
});

describe('recordBookingOverride', () => {
  it('writes one BOOKING_OVERRIDE event per blocked case: who, where, ref, reason', async () => {
    m.rows = [TOWED];
    const g = await guardBooking(USER, ['SBA1234A'], { reason: 'Customer accepted the dent, drivable' });
    if (!g.ok) throw new Error('expected ok');
    expect(await recordBookingOverride(g, USER, { where: 'Rental check-out', ref: 'event 42' })).toBeNull();
    expect(m.recordEvent).toHaveBeenCalledTimes(1);
    const [, caseId, event, actor] = m.recordEvent.mock.calls[0];
    expect(caseId).toBe('c1');
    expect(event).toEqual({
      kind: 'BOOKING_OVERRIDE',
      from: 'TOWED',
      to: 'Rental check-out · event 42 · SBA1234A',
      note: 'Customer accepted the dent, drivable (by mgr@x)',
    });
    expect(actor).toEqual({ userId: 7 });
  });

  it('no override: writes nothing', async () => {
    m.rows = [MINOR];
    const g = await guardBooking(USER, ['SBA1234A'], undefined);
    await recordBookingOverride(g, USER, { where: 'x' });
    expect(m.recordEvent).not.toHaveBeenCalled();
  });

  it('a failed audit write fails the booking: 503 for the caller to return BEFORE it writes anything', async () => {
    m.rows = [TOWED];
    m.recordEvent.mockRejectedValue(new Error('db down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const g = await guardBooking(USER, ['SBA1234A'], { reason: 'Customer accepted the dent, drivable' });
    if (!g.ok) throw new Error('expected ok');
    const res = await recordBookingOverride(g, USER, { where: 'x' });
    expect(res?.status).toBe(503);
    expect((await res?.json()).code).toBe('OVERRIDE_AUDIT_FAILED');
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('BOOKING_OVERRIDE'), expect.any(Error));
    spy.mockRestore();
  });
});

describe('guardMobileBooking (field staff — no override)', () => {
  it('flag off: clear without a read', async () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', '');
    m.rows = [TOWED];
    expect(await guardMobileBooking(['SBA1234A'])).toEqual({ ok: true, hold: null, override: null });
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('WARN: proceeds with the hold', async () => {
    m.rows = [MINOR];
    expect(await guardMobileBooking(['SBA1234A'])).toMatchObject({ ok: true, hold: { level: 'WARN' }, override: null });
  });

  it('BLOCK: 409 with the incident no. and "ask the office", never overridable, no permission lookup', async () => {
    m.rows = [TOWED];
    const g = await guardMobileBooking(['SBA1234A']);
    if (g.ok) throw new Error('expected a block');
    expect(g.response.status).toBe(409);
    expect(await g.response.json()).toEqual({
      success: false,
      error: 'SBA1234A is on accident hold: case ACC-2026-00003 is Towed. Ask the office to clear the case or release the vehicle.',
      code: 'ACCIDENT_HOLD', plate: 'SBA1234A', caseId: 'c1', incidentNo: 'ACC-2026-00003', status: 'TOWED', severity: null,
      canOverride: false,
    });
    expect(m.requirePrincipalAction).not.toHaveBeenCalled();
  });
});
