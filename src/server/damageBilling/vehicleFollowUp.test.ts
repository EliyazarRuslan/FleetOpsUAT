import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
const m = vi.hoisted(() => ({
  audit: vi.fn(async () => {}), view: vi.fn(async () => ({ id: 'a' })), denied: vi.fn(), rowId: vi.fn(), patch: vi.fn(),
  checkIn: vi.fn(), assign: vi.fn(),
}));
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit, logPatchAudit: vi.fn(), logRowDiffAudit: vi.fn() }));
vi.mock('./assessments', async (importOriginal) => ({ ...(await importOriginal<typeof import('./assessments')>()), getAssessment: m.view }));
vi.mock('@/server/vehicleAvailability/patchRow', () => ({
  deniedAvailabilityFields: m.denied, findAvailabilityRowId: m.rowId, patchVehicleAvailability: m.patch,
}));
vi.mock('@/server/workshop/checkIn', () => ({ checkInWorkshopJob: m.checkIn }));
vi.mock('@/server/vendorPortal/release', async () => {
  class ReleaseError extends Error { constructor(msg: string, public status: number) { super(msg); } }
  return { assignVendor: m.assign, ReleaseError };
});

import { AuthError } from '@/lib/auth';
import { ReleaseError } from '@/server/vendorPortal/release';
import { EMPTY_OPTIONS } from '@/lib/damageBilling/adjustments';
import { callsMatching, dbModule, onSql, resetDb } from './__fixtures__/fakeDb';
import { ASSESSMENT_ID } from './__fixtures__/scenario';
import { DamageBillingError } from './errors';
import { resetDamageBillingSchemaCache } from './schema';
import { confirmVehicleStatus, startWorkshopJob } from './vehicleFollowUp';

const P = (await dbModule.getPool()) as never;
const RV = '0x00000000000007D1';
const user = { userId: 7, email: 'cce@gb.com', role: 'cce', roles: ['cce'], branchId: null } as never;
let header: Record<string, unknown>;
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof DamageBillingError ? e.code : e instanceof AuthError ? `AUTH${e.status}` : String(e)));

beforeEach(() => {
  resetDb();
  resetDamageBillingSchemaCache();
  vi.clearAllMocks();
  header = {
    id: ASSESSMENT_ID, ref: 'DMG-2026-00007', condition_id: 'c', voucher_id: 42, vehicle_number: 'SGX1234A', status: 'SENT',
    price_table: 'ASIAN', subtotal: 0, gst_rate: 0.09, gst_amount: 0, total: 0, needs_manager: 0, row_version: RV,
    options: JSON.stringify(EMPTY_OPTIONS), workshop_job_id: null, confirmed_status: null,
  };
  onSql(/FROM fc_damage_assessments a/, () => [header]);
  m.denied.mockResolvedValue([]);
  m.rowId.mockResolvedValue(12);
  m.patch.mockResolvedValue({ ok: true, audited: { status: 'Pending Repair' } });
  m.checkIn.mockResolvedValue({ kind: 'CREATED', job: { id: 'w1' } });
  m.assign.mockResolvedValue({ kind: 'RELEASED', quotationId: 3, vendorId: 'v1' });
});

describe('confirmVehicleStatus', () => {
  it('updates the register row through the shared PATCH logic and stores confirmed_status', async () => {
    await confirmVehicleStatus(P, ASSESSMENT_ID, { rowVersion: RV, status: 'Pending Repair' }, user);
    expect(m.rowId).toHaveBeenCalledWith('SGX1234A');
    expect(m.patch).toHaveBeenCalledWith(user, 12, { status: 'Pending Repair' });
    const upd = callsMatching(/SET confirmed_status = @value/)[0];
    expect(callsMatching(/SET updated_at = GETDATE\(\)\s+OUTPUT/)[0].tx).toBe(true); // claimed under the row lock first
    expect(upd.inputs.value).toBe('Pending Repair');
    expect(m.audit).toHaveBeenCalledWith(user, expect.objectContaining({ fieldName: 'confirmed_status', newValue: 'Pending Repair' }));
  });

  it('no status field permission → 403 before any write', async () => {
    m.denied.mockResolvedValue(['status']);
    expect(await code(confirmVehicleStatus(P, ASSESSMENT_ID, { rowVersion: RV, status: 'Available' }, user))).toBe('AUTH403');
    expect(m.patch).not.toHaveBeenCalled();
  });

  it('not on the register → NOT_ON_REGISTER; stale version → CONFLICT', async () => {
    m.rowId.mockResolvedValueOnce(null);
    expect(await code(confirmVehicleStatus(P, ASSESSMENT_ID, { rowVersion: RV, status: 'Available' }, user))).toBe('NOT_ON_REGISTER');
    expect(await code(confirmVehicleStatus(P, ASSESSMENT_ID, { rowVersion: '0x00000000000007D2', status: 'Available' }, user))).toBe('CONFLICT');
    expect(m.patch).not.toHaveBeenCalled();
  });
});

describe('startWorkshopJob', () => {
  it('opens a BODY_WORK job, stores its id, releases to the vendor', async () => {
    const out = await startWorkshopJob(P, ASSESSMENT_ID, { rowVersion: RV, workshopName: 'Bodyshop A', vendorId: 'v1' }, user);
    expect(m.checkIn).toHaveBeenCalledWith(user, expect.objectContaining({ vehicleNumber: 'SGX1234A', repairType: 'BODY_WORK', workshopName: 'Bodyshop A' }));
    expect(callsMatching(/SET workshop_job_id = @value/)[0].inputs.value).toBe('w1');
    expect(m.assign).toHaveBeenCalledWith({ workshopJobId: 'w1', vendorId: 'v1', actorUserId: 7 });
    expect(out).toMatchObject({ workshopJobId: 'w1', vendor: { ok: true } });
  });

  it('an active job → WORKSHOP_ACTIVE carrying its id; nothing stored', async () => {
    m.checkIn.mockResolvedValue({ kind: 'ACTIVE', active: { id: 'w9', workshopName: 'X', status: 'ONGOING', jobId: null } });
    const err = await startWorkshopJob(P, ASSESSMENT_ID, { rowVersion: RV, workshopName: 'A' }, user).catch((e) => e);
    expect(err).toMatchObject({ code: 'WORKSHOP_ACTIVE', extra: { workshopJobId: 'w9' } });
    expect(callsMatching(/SET workshop_job_id/)).toHaveLength(0);
  });

  it('already started from this assessment → WORKSHOP_ACTIVE without a new job', async () => {
    header = { ...header, workshop_job_id: 'w1' };
    expect(await code(startWorkshopJob(P, ASSESSMENT_ID, { rowVersion: RV, workshopName: 'A' }, user))).toBe('WORKSHOP_ACTIVE');
    expect(m.checkIn).not.toHaveBeenCalled();
  });

  it('a vendor refusal keeps the job and reports the error', async () => {
    m.assign.mockRejectedValue(new ReleaseError('Workshop vendor not found', 404));
    const out = await startWorkshopJob(P, ASSESSMENT_ID, { rowVersion: RV, workshopName: 'A', vendorId: 'v2' }, user);
    expect(out).toMatchObject({ workshopJobId: 'w1', vendor: { ok: false, error: 'Workshop vendor not found' } });
  });
});

describe('M5 #9: claim the row version before acting', () => {
  const lockedRv = (rv: string) => onSql(/FROM fc_damage_assessments a WITH \(UPDLOCK, HOLDLOCK\)/, () => [{ ...header, row_version: rv }]);

  it('a version that moved by the time of the lock → CONFLICT and no workshop job is created', async () => {
    lockedRv('0x00000000000007D2');
    expect(await code(startWorkshopJob(P, ASSESSMENT_ID, { rowVersion: RV, workshopName: 'A' }, user))).toBe('CONFLICT');
    expect(m.checkIn).not.toHaveBeenCalled();
  });

  it('a version that moved by the time of the lock → CONFLICT and the availability status is not changed', async () => {
    lockedRv('0x00000000000007D2');
    expect(await code(confirmVehicleStatus(P, ASSESSMENT_ID, { rowVersion: RV, status: 'Available' }, user))).toBe('CONFLICT');
    expect(m.patch).not.toHaveBeenCalled();
  });

  it('the claim (bumping row_version under the lock) happens before the job is created', async () => {
    const order: string[] = [];
    onSql(/SET updated_at = GETDATE\(\)\s+OUTPUT/, () => { order.push('claim'); return [{ row_version: '0x00000000000007D5' }]; });
    m.checkIn.mockImplementation(async () => { order.push('job'); return { kind: 'CREATED', job: { id: 'w1' } }; });
    await startWorkshopJob(P, ASSESSMENT_ID, { rowVersion: RV, workshopName: 'A' }, user);
    expect(order).toEqual(['claim', 'job']);
    expect(callsMatching(/SET updated_at = GETDATE\(\)\s+OUTPUT/)[0].tx).toBe(true);
  });

  it('a second start racing the first loses at the claim (the claim moved the version)', async () => {
    let locks = 0;
    onSql(/FROM fc_damage_assessments a WITH \(UPDLOCK, HOLDLOCK\)/, () => [{ ...header, row_version: ++locks === 1 ? RV : '0x00000000000007D5' }]);
    await startWorkshopJob(P, ASSESSMENT_ID, { rowVersion: RV, workshopName: 'A' }, user);
    expect(await code(startWorkshopJob(P, ASSESSMENT_ID, { rowVersion: RV, workshopName: 'A' }, user))).toBe('CONFLICT');
    expect(m.checkIn).toHaveBeenCalledTimes(1);
  });

  it('if storing the job id fails after the job was created, the job id is still returned, audited and logged', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    onSql(/SET workshop_job_id = @value/, new Error('connection reset'));
    const out = await startWorkshopJob(P, ASSESSMENT_ID, { rowVersion: RV, workshopName: 'A' }, user);
    expect(out.workshopJobId).toBe('w1');
    expect(m.audit).toHaveBeenCalledWith(user, expect.objectContaining({ fieldName: 'workshop_job_id', newValue: 'w1' }));
    expect(String(err.mock.calls[0][0])).toContain('w1');
    err.mockRestore();
  });
});
