import { beforeEach, describe, expect, it, vi } from 'vitest';
import { callsMatching, db, onSql, resetDb } from '../damageBilling/__fixtures__/fakeDb';

const m = vi.hoisted(() => ({
  hasSchema: vi.fn(),
  detail: vi.fn(),
  denied: vi.fn(),
  findRow: vi.fn(),
  patch: vi.fn(),
  changeStatus: vi.fn(),
  /** Open transactions when patchVehicleAvailability ran (must be 0: no pre-open lock held). */
  openTx: [] as number[],
}));

vi.mock('@/lib/db', async () => (await import('../damageBilling/__fixtures__/fakeDb')).dbModule);
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('./detail', () => ({ getCheckDetail: m.detail }));
vi.mock('@/server/vehicleAvailability/patchRow', () => ({
  deniedAvailabilityFields: m.denied,
  findAvailabilityRowId: m.findRow,
  patchVehicleAvailability: m.patch,
}));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.changeStatus }));

import { AuthError } from '@/lib/auth';
import { getPool } from '@/lib/db';
import type { VehicleStatusInput } from '@/lib/preopen/vehicleStatus';
import type { AuthUser } from '@/types/auth';
import { PreopenError } from './errors';
import { confirmPreopenVehicleStatus } from './vehicleStatus';

const CHECK_ID = '6f1c1d1e-0000-4000-8000-000000000001';
const RV = '0x00000000000007D1';
const STALE = '0x00000000000007D0';
const CCE = { userId: 5, email: 'cce@example.com', fullName: 'Cee Cee', role: 'cce', roles: ['cce'], branchId: null } as unknown as AuthUser;

const HEADER = /FROM fc_preopen_checks c/;
const LOCKED_HEADER = /FROM fc_preopen_checks c WITH \(UPDLOCK, HOLDLOCK\)/;
const CLAIM = /UPDATE fc_preopen_checks SET updated_at = GETDATE\(\) WHERE id = @id/;
const STAMP = /UPDATE fc_preopen_checks SET confirmed_status = @status/;
const EVENT = /INSERT INTO fc_preopen_events/;
const WRITES = /INSERT|UPDATE/;

const headerRow = (over: Record<string, unknown> = {}) => ({
  id: CHECK_ID, ref: 'POC-2026-00012', voucher_id: 42, condition_id: 'cond-1', vehicle_number: 'SBZ1234A',
  status: 'IN_PREP', submitted_by: 'mu-7', submitted_by_name: 'Field Ong', submitted_at: new Date('2026-11-04T09:30:00Z'),
  qc_signed_by_user_id: null, qc_signed_by_name: null, qc_signed_at: null, qc_note: null, qc_pdf_url: null,
  suggested_status: null, confirmed_status: null, consumed_by_kind: null, consumed_ref: null, consumed_at: null,
  lapsed_at: null, created_at: new Date('2026-11-04T09:31:00Z'), updated_at: new Date('2026-11-04T10:00:00Z'),
  row_version: RV, ...over,
});

const given = (over: Record<string, unknown> = {}): void => onSql(HEADER, [headerRow(over)]);
const input = (over: Record<string, unknown> = {}): VehicleStatusInput =>
  ({ rowVersion: RV, status: 'Pending QC', ...over }) as VehicleStatusInput;
const wrote = (): boolean => db.calls.some((c) => WRITES.test(c.sql));
const firstIndex = (re: RegExp): number => db.calls.findIndex((c) => re.test(c.sql));
const openTx = (): number => db.begins - db.commits - db.rollbacks;

async function rejects(p: Promise<unknown>, code: string): Promise<PreopenError> {
  const error = await p.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(PreopenError);
  expect((error as PreopenError).code).toBe(code);
  return error as PreopenError;
}

let pool: Awaited<ReturnType<typeof getPool>>;

beforeEach(async () => {
  vi.clearAllMocks();
  resetDb();
  m.openTx.length = 0;
  m.hasSchema.mockResolvedValue(true);
  m.detail.mockImplementation(async (_pool: unknown, id: string) => ({ id, fresh: true }));
  m.denied.mockResolvedValue([]);
  m.findRow.mockResolvedValue(77);
  m.patch.mockImplementation(async () => {
    m.openTx.push(openTx());
    return { ok: true, audited: { status: 'Pending QC' } };
  });
  pool = await getPool();
});

describe('confirmPreopenVehicleStatus — happy path', () => {
  it('claims, patches the register row, stamps confirmed_status and records VEHICLE_STATUS in one transaction', async () => {
    given({ confirmed_status: 'Available' });
    const out = await confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE);

    expect(m.denied).toHaveBeenCalledWith(CCE, { status: 'Pending QC' });
    expect(m.findRow).toHaveBeenCalledWith('SBZ1234A');
    expect(m.patch).toHaveBeenCalledWith(CCE, 77, { status: 'Pending QC' });
    const stamp = callsMatching(STAMP)[0];
    expect(stamp.tx).toBe(true);
    expect(stamp.inputs).toMatchObject({ id: CHECK_ID, status: 'Pending QC' });
    const events = callsMatching(EVENT);
    expect(events).toHaveLength(1);
    expect(events[0].tx).toBe(true);
    expect(events[0].inputs).toMatchObject({
      check_id: CHECK_ID, kind: 'VEHICLE_STATUS', from_value: 'Available', to_value: 'Pending QC', actor_user_id: 5,
    });
    expect(firstIndex(STAMP)).toBeLessThan(firstIndex(EVENT));
    expect(out).toEqual({ id: CHECK_ID, fresh: true });
  });

  it('claims the check (locked, version, bump) before the patch and holds no lock while patching', async () => {
    given();
    m.patch.mockImplementation(async () => {
      m.openTx.push(openTx());
      expect(callsMatching(CLAIM)).toHaveLength(1);
      expect(callsMatching(STAMP)).toHaveLength(0);
      return { ok: true, audited: {} };
    });
    await confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE);
    expect(callsMatching(CLAIM)[0].tx).toBe(true);
    expect(firstIndex(LOCKED_HEADER)).toBeLessThan(firstIndex(CLAIM));
    expect(m.openTx).toEqual([0]);
  });

  it('confirms Available on a QC-passed check', async () => {
    given({ status: 'QC_PASSED' });
    await confirmPreopenVehicleStatus(pool as never, CHECK_ID, input({ status: 'Available' }), CCE);
    expect(m.patch).toHaveBeenCalledWith(CCE, 77, { status: 'Available' });
    expect(callsMatching(STAMP)[0].inputs.status).toBe('Available');
  });

  it('never calls changeVehicleStatus (availability register only)', async () => {
    given();
    await confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE);
    expect(m.changeStatus).not.toHaveBeenCalled();
  });

  it('a failed stamp is logged and the register change still stands', async () => {
    given();
    onSql(STAMP, new Error('boom'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE);
    expect(out).toEqual({ id: CHECK_ID, fresh: true });
    expect(db.rollbacks).toBe(1);
    expect(log.mock.calls.some((c) => String(c[0]).includes('Pending QC'))).toBe(true);
    log.mockRestore();
  });
});

describe('confirmPreopenVehicleStatus — refusals', () => {
  it('a denied status field → AuthError 403, before the claim', async () => {
    given();
    m.denied.mockResolvedValue(['status']);
    const error = await confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(AuthError);
    expect((error as AuthError).status).toBe(403);
    expect(wrote()).toBe(false);
    expect(m.patch).not.toHaveBeenCalled();
  });

  it('a plate missing from the register → NOT_ON_REGISTER 409, before the claim', async () => {
    given();
    m.findRow.mockResolvedValue(null);
    const error = await rejects(confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE), 'NOT_ON_REGISTER');
    expect(error.status).toBe(409);
    expect(wrote()).toBe(false);
    expect(m.patch).not.toHaveBeenCalled();
  });

  it('maps a failed patch: 403 → AuthError, 404 → NOT_ON_REGISTER, 400 → INVALID; nothing stamped', async () => {
    given();
    m.patch.mockResolvedValueOnce({ ok: false, status: 403, error: 'No permission to edit: status' });
    const denied = await confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE).then(() => null, (e: unknown) => e);
    expect(denied).toBeInstanceOf(AuthError);
    expect((denied as AuthError).status).toBe(403);

    m.patch.mockResolvedValueOnce({ ok: false, status: 404, error: 'Row not found' });
    await rejects(confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE), 'NOT_ON_REGISTER');

    m.patch.mockResolvedValueOnce({ ok: false, status: 400, error: 'Unknown status "x"' });
    await rejects(confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE), 'INVALID');

    expect(callsMatching(STAMP)).toHaveLength(0);
    expect(callsMatching(EVENT)).toHaveLength(0);
  });

  it('a stale rowVersion → CONFLICT, no write and no patch', async () => {
    given({ row_version: STALE });
    await rejects(confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE), 'CONFLICT');
    expect(wrote()).toBe(false);
    expect(m.patch).not.toHaveBeenCalled();
  });

  it('a version that moved by the time of the lock → CONFLICT, rolled back, no patch', async () => {
    given();
    onSql(LOCKED_HEADER, [headerRow({ row_version: '0x00000000000007D2' })]);
    await rejects(confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE), 'CONFLICT');
    expect(callsMatching(CLAIM)).toHaveLength(0);
    expect(db.rollbacks).toBe(1);
    expect(m.patch).not.toHaveBeenCalled();
  });

  it('a consumed or lapsed check → BAD_STATUS; an unknown check → NOT_FOUND; no write', async () => {
    given({ status: 'CONSUMED' });
    await rejects(confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE), 'BAD_STATUS');
    given({ status: 'LAPSED' });
    await rejects(confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE), 'BAD_STATUS');
    onSql(HEADER, []);
    await rejects(confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE), 'NOT_FOUND');
    expect(wrote()).toBe(false);
    expect(m.patch).not.toHaveBeenCalled();
  });

  it('refuses a status outside Pending QC / Available, or an extra key, before any read', async () => {
    given();
    await rejects(confirmPreopenVehicleStatus(pool as never, CHECK_ID, input({ status: 'Rented' }), CCE), 'INVALID');
    await rejects(confirmPreopenVehicleStatus(pool as never, CHECK_ID, input({ extra: 1 }), CCE), 'INVALID');
    await rejects(confirmPreopenVehicleStatus(pool as never, CHECK_ID, input({ rowVersion: 'nope' }), CCE), 'INVALID');
    expect(db.calls).toHaveLength(0);
    expect(m.denied).not.toHaveBeenCalled();
  });

  it('answers NOT_READY when the schema is absent, before any read', async () => {
    m.hasSchema.mockResolvedValue(false);
    await rejects(confirmPreopenVehicleStatus(pool as never, CHECK_ID, input(), CCE), 'NOT_READY');
    expect(db.calls).toHaveLength(0);
    expect(m.denied).not.toHaveBeenCalled();
  });
});
