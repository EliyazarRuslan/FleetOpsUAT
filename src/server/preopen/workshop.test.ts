import { beforeEach, describe, expect, it, vi } from 'vitest';
import { callsMatching, db, onSql, resetDb } from '../damageBilling/__fixtures__/fakeDb';

const m = vi.hoisted(() => ({
  hasSchema: vi.fn(),
  detail: vi.fn(),
  checkIn: vi.fn(),
  assign: vi.fn(),
  audit: vi.fn(),
  /** Open transactions when checkInWorkshopJob / assignVendor ran (must be 0: no pre-open lock held). */
  openTx: [] as number[],
}));

vi.mock('@/lib/db', async () => (await import('../damageBilling/__fixtures__/fakeDb')).dbModule);
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('./detail', () => ({ getCheckDetail: m.detail }));
vi.mock('@/server/workshop/checkIn', () => ({ checkInWorkshopJob: m.checkIn }));
vi.mock('@/server/vendorPortal/release', () => {
  class ReleaseError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
  }
  return { assignVendor: m.assign, ReleaseError };
});
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit }));

import { getPool } from '@/lib/db';
import { ReleaseError } from '@/server/vendorPortal/release';
import { PreopenError } from './errors';
import { repairTypeFor, sendToWorkshop, workshopNotes } from './workshop';

const CHECK_ID = '6f1c1d1e-0000-4000-8000-000000000001';
const A1 = '6f1c1d1e-0000-4000-8000-0000000000a1';
const A2 = '6f1c1d1e-0000-4000-8000-0000000000a2';
const A3 = '6f1c1d1e-0000-4000-8000-0000000000a3';
const RV = '0x00000000000007D1';
const STALE = '0x00000000000007D0';
const CCE = { userId: 5, email: 'cce@example.com', fullName: 'Cee Cee' };

const HEADER = /FROM fc_preopen_checks c/;
const LOCKED_HEADER = /FROM fc_preopen_checks c WITH \(UPDLOCK, HOLDLOCK\)/;
const ACTIONS = /FROM fc_preopen_actions a/;
const ACTIVE_JOB = /FROM workshop_jobs w/;
const CLAIM = /UPDATE fc_preopen_checks SET updated_at = GETDATE\(\) WHERE id = @id/;
const STAMP = /UPDATE fc_preopen_actions/;
const BUMP = /UPDATE fc_preopen_checks SET status = @status/;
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

const actionRow = (over: Record<string, unknown> = {}) => ({
  id: A1, check_id: CHECK_ID, source: 'DERIVED', category: 'BODYWORK', label: 'Front bumper scratch', field_ref: null,
  mark_ids: '[]', status: 'OPEN', assignee_note: null, done_note: null, waive_reason: null,
  done_by_user_id: null, done_by_name: null, done_at: null,
  verified_by_user_id: null, verified_by_name: null, verified_at: null, workshop_job_id: null, sort: 0,
  created_by_user_id: null, created_at: new Date('2026-11-04T09:31:00Z'), updated_at: null,
  ...over,
});

const ACTION_ROWS = [
  actionRow({ id: A1, category: 'BODYWORK', label: 'Front bumper scratch', sort: 0 }),
  actionRow({ id: A2, category: 'BODYWORK', label: 'Rear door dent', status: 'IN_PROGRESS', sort: 1 }),
  actionRow({ id: A3, category: 'TYRES', label: 'Front left tyre worn', sort: 2 }),
];

function given(header: Record<string, unknown> = {}, actions = ACTION_ROWS): void {
  onSql(HEADER, [headerRow(header)]);
  onSql(ACTIONS, actions);
}

const input = (over: Record<string, unknown> = {}) => ({ rowVersion: RV, actionIds: [A1, A2], workshopName: 'Bodyshop A', ...over });
const wrote = (): boolean => db.calls.some((c) => WRITES.test(c.sql));
const firstIndex = (re: RegExp): number => db.calls.findIndex((c) => re.test(c.sql));
const kinds = (): unknown[] => callsMatching(EVENT).map((c) => c.inputs.kind);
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
  m.audit.mockResolvedValue(undefined);
  m.checkIn.mockImplementation(async () => {
    m.openTx.push(openTx());
    return { kind: 'CREATED', job: { id: 'job-w1' } };
  });
  m.assign.mockImplementation(async () => {
    m.openTx.push(openTx());
    return { kind: 'RELEASED', quotationId: 3, vendorId: 'v1' };
  });
  pool = await getPool();
});

describe('pure helpers', () => {
  it('maps the repair type: BODY_WORK only when every action is BODYWORK', () => {
    expect(repairTypeFor([{ category: 'BODYWORK' }, { category: 'BODYWORK' }])).toBe('BODY_WORK');
    expect(repairTypeFor([{ category: 'BODYWORK' }, { category: 'TYRES' }])).toBe('GENERAL_REPAIR');
    expect(repairTypeFor([{ category: 'ELECTRICAL' }])).toBe('GENERAL_REPAIR');
  });

  it('builds the job notes from the ref and the labels, at most 500 characters', () => {
    expect(workshopNotes('POC-2026-00012', [{ label: 'Bumper' }, { label: 'Door' }])).toBe('Pre-open POC-2026-00012: Bumper; Door');
    const long = workshopNotes('POC-2026-00012', Array.from({ length: 20 }, (_, i) => ({ label: `${'x'.repeat(290)} ${i}` })));
    expect(long.length).toBeLessThanOrEqual(500);
    expect(long.startsWith('Pre-open POC-2026-00012: ')).toBe(true);
  });
});

describe('sendToWorkshop — a new job', () => {
  it('claims, opens a BODY_WORK job, stamps the actions IN_PROGRESS and records WORKSHOP in the stamp transaction', async () => {
    given();
    const out = await sendToWorkshop(pool as never, CHECK_ID, input(), CCE);

    expect(m.checkIn).toHaveBeenCalledWith(CCE, {
      vehicleNumber: 'SBZ1234A', workshopName: 'Bodyshop A', repairType: 'BODY_WORK',
      notes: 'Pre-open POC-2026-00012: Front bumper scratch; Rear door dent',
    });
    const stamp = callsMatching(STAMP)[0];
    expect(stamp.tx).toBe(true);
    expect(stamp.inputs).toMatchObject({ check_id: CHECK_ID, job: 'job-w1', a0: A1, a1: A2 });
    expect(stamp.sql).toMatch(/workshop_job_id = @job/);
    expect(stamp.sql).toMatch(/CASE WHEN status = 'OPEN' THEN 'IN_PROGRESS' ELSE status END/);
    expect(stamp.sql).toMatch(/workshop_job_id IS NULL/);
    expect(kinds()).toEqual(['WORKSHOP']);
    const event = callsMatching(EVENT)[0];
    expect(event.tx).toBe(true);
    expect(event.inputs).toMatchObject({ check_id: CHECK_ID, to_value: 'job-w1', actor_user_id: CCE.userId });
    expect(String(event.inputs.note)).toContain('Bodyshop A');
    expect(m.assign).not.toHaveBeenCalled();
    expect(out).toEqual({ check: { id: CHECK_ID, fresh: true }, workshopJobId: 'job-w1', vendor: null });
  });

  it('opens a GENERAL_REPAIR job when any selected action is not BODYWORK', async () => {
    given();
    await sendToWorkshop(pool as never, CHECK_ID, input({ actionIds: [A1, A3] }), CCE);
    expect(m.checkIn.mock.calls[0][1]).toMatchObject({ repairType: 'GENERAL_REPAIR' });
  });

  it('claims the check (locked, version, bump) before the job, and holds no lock while acting', async () => {
    given();
    m.checkIn.mockImplementation(async () => {
      m.openTx.push(openTx());
      expect(callsMatching(CLAIM)).toHaveLength(1);
      expect(callsMatching(STAMP)).toHaveLength(0);
      return { kind: 'CREATED', job: { id: 'job-w1' } };
    });
    await sendToWorkshop(pool as never, CHECK_ID, input({ vendorId: 'v1' }), CCE);
    const claim = callsMatching(CLAIM)[0];
    expect(claim.tx).toBe(true);
    expect(firstIndex(LOCKED_HEADER)).toBeLessThan(firstIndex(CLAIM));
    expect(m.openTx).toEqual([0, 0]);
  });

  it('moves a SUBMITTED check to IN_PREP with a STATUS event', async () => {
    given({ status: 'SUBMITTED' });
    await sendToWorkshop(pool as never, CHECK_ID, input(), CCE);
    expect(callsMatching(BUMP)[0].inputs).toMatchObject({ id: CHECK_ID, status: 'IN_PREP' });
    expect(kinds()).toEqual(['WORKSHOP', 'STATUS']);
  });

  it('VEHICLE_NOT_FOUND → NOT_FOUND, nothing stamped', async () => {
    given();
    m.checkIn.mockResolvedValue({ kind: 'VEHICLE_NOT_FOUND' });
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input(), CCE), 'NOT_FOUND');
    expect(callsMatching(STAMP)).toHaveLength(0);
  });

  it('an active job found before the claim → WORKSHOP_ACTIVE with its id; no claim, no job', async () => {
    given();
    onSql(ACTIVE_JOB, [{ id: 'job-old', status: 'IN_REPAIR', workshop_name: 'Bodyshop B' }]);
    const error = await rejects(sendToWorkshop(pool as never, CHECK_ID, input(), CCE), 'WORKSHOP_ACTIVE');
    expect(error.extra).toEqual({ workshopJobId: 'job-old' });
    expect(error.status).toBe(409);
    expect(callsMatching(ACTIVE_JOB)[0].inputs.plate).toBe('SBZ1234A');
    expect(m.checkIn).not.toHaveBeenCalled();
    expect(wrote()).toBe(false);
  });

  it('a job opened by someone else meanwhile (checkIn ACTIVE) → WORKSHOP_ACTIVE with its id and the post-claim version; nothing stamped', async () => {
    const BUMPED = '0x00000000000007D2';
    // The claim's UPDATE moves row_version: header reads after it see the new one.
    onSql(HEADER, () => [headerRow({ row_version: callsMatching(CLAIM).length > 0 ? BUMPED : RV })]);
    onSql(ACTIONS, ACTION_ROWS);
    m.checkIn.mockResolvedValue({ kind: 'ACTIVE', active: { id: 'job-race', jobId: null, status: 'CHECK_IN', workshopName: 'X' } });
    const error = await rejects(sendToWorkshop(pool as never, CHECK_ID, input(), CCE), 'WORKSHOP_ACTIVE');
    // "Link to job" resends with this version; the drawer's own is stale after the claim.
    expect(error.extra).toEqual({ workshopJobId: 'job-race', rowVersion: BUMPED });
    expect(error.status).toBe(409);
    expect(callsMatching(STAMP)).toHaveLength(0);
  });

  it('a raced WORKSHOP_ACTIVE still answers with the job id when the version read-back fails', async () => {
    onSql(HEADER, () => (callsMatching(CLAIM).length > 0 ? new Error('read failed') : [headerRow()]));
    onSql(ACTIONS, ACTION_ROWS);
    m.checkIn.mockResolvedValue({ kind: 'ACTIVE', active: { id: 'job-race', jobId: null, status: 'CHECK_IN', workshopName: 'X' } });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = await rejects(sendToWorkshop(pool as never, CHECK_ID, input(), CCE), 'WORKSHOP_ACTIVE');
    expect(error.extra).toEqual({ workshopJobId: 'job-race' });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('a failed stamp is logged and the job still stands (id returned)', async () => {
    given();
    onSql(STAMP, new Error('boom'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await sendToWorkshop(pool as never, CHECK_ID, input(), CCE);
    expect(out.workshopJobId).toBe('job-w1');
    expect(db.rollbacks).toBe(1);
    expect(log.mock.calls.some((c) => String(c[0]).includes('job-w1'))).toBe(true);
    log.mockRestore();
  });
});

describe('sendToWorkshop — vendor', () => {
  it('releases the job to the vendor and audits the assignment', async () => {
    given();
    const out = await sendToWorkshop(pool as never, CHECK_ID, input({ vendorId: 'v1' }), CCE);
    expect(m.assign).toHaveBeenCalledWith({ workshopJobId: 'job-w1', vendorId: 'v1', actorUserId: CCE.userId });
    expect(out.vendor).toEqual({ ok: true, result: { kind: 'RELEASED', quotationId: 3, vendorId: 'v1' } });
    expect(m.audit).toHaveBeenCalledWith(CCE, expect.objectContaining({ module: 'workshop', recordId: 'job-w1', newValue: 'v1' }));
  });

  it('a vendor refusal never fails the call', async () => {
    given();
    m.assign.mockRejectedValue(new ReleaseError('Vendor is inactive', 409));
    const out = await sendToWorkshop(pool as never, CHECK_ID, input({ vendorId: 'v2' }), CCE);
    expect(out).toMatchObject({ workshopJobId: 'job-w1', vendor: { ok: false, error: 'Vendor is inactive' } });
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('an unexpected vendor failure is logged and reported generically', async () => {
    given();
    m.assign.mockRejectedValue(new Error('db down'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await sendToWorkshop(pool as never, CHECK_ID, input({ vendorId: 'v2' }), CCE);
    expect(out.vendor).toEqual({ ok: false, error: 'Could not send the job to the vendor — assign it from Workshop' });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe('sendToWorkshop — link to the active job', () => {
  it('only stamps the active job id: no new job, no vendor release', async () => {
    given();
    onSql(ACTIVE_JOB, [{ id: 'job-old', status: 'IN_REPAIR', workshop_name: 'Bodyshop B' }]);
    const out = await sendToWorkshop(pool as never, CHECK_ID, input({ linkJobId: 'job-old', vendorId: 'v1' }), CCE);
    expect(m.checkIn).not.toHaveBeenCalled();
    expect(m.assign).not.toHaveBeenCalled();
    expect(firstIndex(CLAIM)).toBeLessThan(firstIndex(STAMP));
    expect(callsMatching(STAMP)[0].inputs.job).toBe('job-old');
    expect(kinds()).toEqual(['WORKSHOP']);
    expect(String(callsMatching(EVENT)[0].inputs.note)).toMatch(/Linked/);
    expect(out).toEqual({ check: { id: CHECK_ID, fresh: true }, workshopJobId: 'job-old', vendor: null });
  });

  it('refuses a job that is not the vehicle\'s active job (BAD_STATUS), before any write', async () => {
    given();
    onSql(ACTIVE_JOB, [{ id: 'job-other', status: 'IN_REPAIR', workshop_name: 'Bodyshop B' }]);
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input({ linkJobId: 'job-old' }), CCE), 'BAD_STATUS');
    onSql(ACTIVE_JOB, []);
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input({ linkJobId: 'job-old' }), CCE), 'BAD_STATUS');
    expect(wrote()).toBe(false);
    expect(m.checkIn).not.toHaveBeenCalled();
  });
});

describe('sendToWorkshop — validation and concurrency', () => {
  it('refuses an action that is not on the check, done or waived, or already at a workshop (BAD_STATUS, no write)', async () => {
    const OTHER = '6f1c1d1e-0000-4000-8000-0000000000ff';
    given({}, [
      actionRow({ id: A1 }),
      actionRow({ id: A2, status: 'DONE' }),
      actionRow({ id: A3, workshop_job_id: 'job-x' }),
    ]);
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input({ actionIds: [A1, OTHER] }), CCE), 'BAD_STATUS');
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input({ actionIds: [A1, A2] }), CCE), 'BAD_STATUS');
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input({ actionIds: [A3] }), CCE), 'BAD_STATUS');
    expect(wrote()).toBe(false);
    expect(m.checkIn).not.toHaveBeenCalled();
  });

  it('a stale rowVersion → CONFLICT with no write and no job', async () => {
    given({ row_version: STALE });
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input(), CCE), 'CONFLICT');
    expect(wrote()).toBe(false);
    expect(m.checkIn).not.toHaveBeenCalled();
  });

  it('a version that moved by the time of the lock → CONFLICT and no job is created', async () => {
    given();
    onSql(LOCKED_HEADER, [headerRow({ row_version: '0x00000000000007D2' })]);
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input(), CCE), 'CONFLICT');
    expect(callsMatching(CLAIM)).toHaveLength(0);
    expect(db.rollbacks).toBe(1);
    expect(m.checkIn).not.toHaveBeenCalled();
  });

  it('a terminal check → BAD_STATUS, an unknown check → NOT_FOUND', async () => {
    given({ status: 'QC_PASSED' });
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input(), CCE), 'BAD_STATUS');
    onSql(HEADER, []);
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input(), CCE), 'NOT_FOUND');
    expect(wrote()).toBe(false);
  });

  it('refuses bad input before any read: no actions, more than 20, a duplicate, a blank workshop', async () => {
    given();
    const many = Array.from({ length: 21 }, (_, i) => `6f1c1d1e-0000-4000-8000-${String(i).padStart(12, '0')}`);
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input({ actionIds: [] }), CCE), 'INVALID');
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input({ actionIds: many }), CCE), 'INVALID');
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input({ actionIds: [A1, A1] }), CCE), 'INVALID');
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input({ workshopName: '  ' }), CCE), 'INVALID');
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input({ extra: 1 }), CCE), 'INVALID');
    expect(db.calls).toHaveLength(0);
  });

  it('answers NOT_READY when the schema is absent, before any read', async () => {
    m.hasSchema.mockResolvedValue(false);
    await rejects(sendToWorkshop(pool as never, CHECK_ID, input(), CCE), 'NOT_READY');
    expect(db.calls).toHaveLength(0);
  });
});
