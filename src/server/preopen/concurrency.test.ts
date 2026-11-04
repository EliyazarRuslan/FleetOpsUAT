/**
 * Pre-open races (plan Task 5.2) against a fake pool that models SQL Server's
 * UPDLOCK / HOLDLOCK row and range locks, deadlock detection and commit-only
 * visibility (__fixtures__/lockingDb.ts). The real services run unchanged:
 * create, QC pass vs action re-open, consume, lapse, the guard and the
 * workshop send, and the user-driven check writes (QC pass / fail, action
 * moves) against the plate-range writers (consume, lapse, supersede). Every
 * case asserts no deadlock and no stray transaction.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import {
  barrier, before, committed, committedCounter, fake, isLocked, isWaitingOn, resetLockingDb, seed, until,
} from './__fixtures__/lockingDb';

const m = vi.hoisted(() => ({ getVoucher: vi.fn(), render: vi.fn(), checkIn: vi.fn() }));

vi.mock('@/lib/db', async () => (await import('./__fixtures__/lockingDb')).dbModule);
vi.mock('@/lib/preopen/flag', () => ({ preopenQcEnabled: () => true, preopenQcEnabledInBrowserBundle: () => true }));
vi.mock('./schema', () => ({ hasPreopenQcSchema: async () => true }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({ getVoucherFormWithOwner: m.getVoucher }));
vi.mock('@/server/vehicleCondition/store.read', () => ({ getConditionsForVoucherStaff: async () => [] }));
vi.mock('@/server/vehicleCondition/staffDetail', () => ({ getVehicleCheckDetail: async () => null }));
vi.mock('@/server/appSettings', () => ({
  getNumberSetting: async (key: string) => (key === 'preopen.tyre_max_age_years' ? 6 : 3.5),
  getEnumSetting: async () => 'block',
}));
vi.mock('./qcPdfStore', () => ({ renderAndStoreQc: m.render }));
vi.mock('./handoverJob', () => ({
  verifyHandoverJob: async (raw: string | null | undefined) => (raw === 'J-77' ? raw : null),
  resolveHandoffDetailingJob: async () => null,
}));
vi.mock('@/server/accessControl', () => ({ requirePrincipalAction: async () => undefined }));
vi.mock('@/server/workshop/checkIn', () => ({ checkInWorkshopJob: m.checkIn }));
vi.mock('@/server/vendorPortal/release', () => ({ assignVendor: vi.fn(), ReleaseError: class ReleaseError extends Error {} }));
vi.mock('@/server/audit', () => ({ logActionAudit: async () => undefined }));

import { getPool } from '@/lib/db';
import { moveAction, reopenAction } from './actions';
import { consumePreOpen, lapsePreOpen, type ConsumePreOpenInput } from './consume';
import { ensurePreopenCheck } from './create';
import { guardMobilePreOpen } from './guard';
import { failQc, signQc } from './qc';
import { sendToWorkshop } from './workshop';

type Row = Record<string, unknown>;

const PLATE = 'SBZ1234A';
const PLATE_LOCK = `plate:${PLATE}`;
const OLD = '6f1c1d1e-0000-4000-8000-000000000001';
const A1 = '6f1c1d1e-0000-4000-8000-0000000000a1';
const RV = '0x00000000000007D1';
const SIGNED = new Date('2026-11-04T09:30:00Z');
const PDF = `/uploads/preopen-qc/${OLD}/0b7c2f4e-1111-4222-8333-444455556666.pdf`;
const QC_LEAD = { userId: 9, email: 'qc@example.com', fullName: 'Quinn Lead' };
const OTHER_QC_LEAD = { userId: 11 };
const CCE = { userId: 5, email: 'cce@example.com', fullName: 'Cee Cee' };

const CHECK_LOOKUP = /^SELECT id FROM fc_preopen_checks WHERE voucher_id = @voucher_id$/;
const MERGE = /^MERGE fc_preopen_check_counters/;
const INSERT_CHECK = /^INSERT INTO fc_preopen_checks /;
const LOCK_LATEST = /^SELECT TOP 1 id, ref, status, consumed_at, lapsed_at, consumed_ref FROM fc_preopen_checks WITH/;
const CONSUME_UPDATE = /^UPDATE fc_preopen_checks SET status = 'CONSUMED'/;
const LAPSE_UPDATE = /^UPDATE fc_preopen_checks SET status = 'LAPSED'/;
const ACTIVE_JOB = /FROM workshop_jobs w /;
const QC_PASS_UPDATE = /^UPDATE fc_preopen_checks SET status = 'QC_PASSED'/;
const QC_FAIL_UPDATE = /^UPDATE fc_preopen_checks SET status = 'QC_FAILED'/;
const FINISH_UPDATE = /^UPDATE fc_preopen_checks SET status = @status/;
const CHECK_LOCK = `check:${OLD}`;
const someoneQueued = (): boolean => isWaitingOn(PLATE_LOCK) || isWaitingOn(CHECK_LOCK);

function seedCheck(over: Row = {}): void {
  seed('checks', {
    id: OLD, ref: 'POC-2026-00012', voucher_id: 40, condition_id: null, vehicle_number: PLATE, status: 'QC_PASSED',
    submitted_by: 'mu-7', submitted_by_name: 'Field Ong', submitted_at: SIGNED,
    qc_signed_by_user_id: 9, qc_signed_at: new Date('2026-11-04T12:00:00Z'), qc_note: null, qc_pdf_url: PDF,
    suggested_status: 'Available', confirmed_status: null, consumed_by_kind: null, consumed_ref: null, consumed_at: null,
    lapsed_at: null, created_at: SIGNED, updated_at: SIGNED, row_version: RV, ...over,
  });
}

function seedAction(over: Row = {}): void {
  seed('actions', {
    id: A1, check_id: OLD, source: 'DERIVED', category: 'BODYWORK', label: 'Front bumper scratch', field_ref: null,
    mark_ids: '[]', status: 'OPEN', assignee_note: null, done_note: null, waive_reason: null, done_by_user_id: null,
    done_at: null, verified_by_user_id: null, verified_at: null, workshop_job_id: null, sort: 0, created_by_user_id: null,
    created_at: SIGNED, updated_at: null, ...over,
  });
}

function voucher(id: number, plate: string, signedAt: string): { form: VehicleVoucherForm; createdByMobileUser: string } {
  const form = {
    id, voucherNo: `VF-0000${id}`, voucherType: 'pre-open-check', status: 'SIGNED', jobId: null, vehicleNumber: plate,
    company: null, formData: { 'kit.jack': 'MISSING' }, signatures: [], pdfUrl: '/api/uploads/v.pdf',
    createdByName: 'Field Ong', createdAt: signedAt, updatedAt: null, signedAt,
  } as unknown as VehicleVoucherForm;
  return { form, createdByMobileUser: 'mu-7' };
}

const eventsOf = (kind: string): Row[] => committed('events').filter((e) => e.kind === kind);
const checkRow = (id = OLD): Row | undefined => committed('checks').find((c) => c.id === id);
const consume = (ref: string, over: Partial<ConsumePreOpenInput> = {}) =>
  consumePreOpen({ plate: PLATE, kind: 'RENTAL_CHECK_OUT', ref, guardKind: 'VALID', actor: { userId: 5 }, ...over });

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve };
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  resetLockingDb();
  m.getVoucher.mockImplementation(async (id: number) =>
    (id === 43 ? voucher(43, 'SKA 9 Z', '2026-11-04T15:00:00.000Z') : voucher(id, ' sbz 1234 a ', '2026-11-04T15:00:00.000Z')));
  m.render.mockResolvedValue(PDF);
  m.checkIn.mockResolvedValue({ kind: 'CREATED', job: { id: 'WJ-1' } });
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  expect(fake.unhandled).toEqual([]);
  expect(fake.deadlocks).toBe(0);
  expect(fake.open.size).toBe(0);
  expect(consoleError).not.toHaveBeenCalled();
  consoleError.mockRestore();
});

describe('create: two generate replays race ensurePreopenCheck', () => {
  it('one check, one ref; the loser answers EXISTS and its rollback leaves no gap in the counter', async () => {
    barrier(CHECK_LOOKUP, 2); // both replays pass the read-pool fast path before either commits
    const results = await Promise.all([ensurePreopenCheck(42), ensurePreopenCheck(42)]);
    const winner = results.find((r) => r.created);
    const loser = results.find((r) => !r.created);
    expect(winner).toMatchObject({ created: true, ref: 'POC-2026-00001' });
    expect(loser).toEqual({ created: false, reason: 'EXISTS', checkId: winner && 'checkId' in winner ? winner.checkId : '' });
    expect(committed('checks')).toHaveLength(1);
    expect(eventsOf('CREATED')).toHaveLength(1);
    expect(committed('actions').every((a) => winner && 'checkId' in winner && a.check_id === winner.checkId)).toBe(true);
    expect(fake.rollbacks).toBe(1);
    expect(committedCounter()).toBe(1);

    await expect(ensurePreopenCheck(43)).resolves.toMatchObject({ created: true, ref: 'POC-2026-00002' });
  });
});

describe('QC PASS racing an action re-open on the same rowVersion', () => {
  function seedReadyForQc(): void {
    seedCheck({ status: 'READY_FOR_QC', qc_signed_by_user_id: null, qc_signed_at: null, qc_pdf_url: null, suggested_status: null });
    seedAction({ status: 'DONE', done_note: 'Polished', done_by_user_id: 5, done_at: SIGNED, verified_by_user_id: 9, verified_at: SIGNED });
  }

  it('a PASS that loses after rendering leaves only an orphan PDF (no URL stored)', async () => {
    seedReadyForQc();
    const gate = deferred();
    m.render.mockImplementation(async () => { await gate.promise; return PDF; });
    const pool = await getPool();
    const pass = signQc(pool, OLD, { outcome: 'PASS', rowVersion: RV }, QC_LEAD);
    await until(() => m.render.mock.calls.length === 1, 'the PASS to render its PDF');
    await reopenAction(pool, OLD, A1, { rowVersion: RV, note: 'Scratch still visible' }, OTHER_QC_LEAD);
    gate.resolve();

    await expect(pass).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(m.render).toHaveBeenCalledTimes(1);
    expect(checkRow()).toMatchObject({ status: 'IN_PREP', qc_pdf_url: null, qc_signed_by_user_id: null, qc_signed_at: null });
    expect(eventsOf('QC_PASS')).toHaveLength(0);
    expect(eventsOf('ACTION_REOPENED')).toHaveLength(1);
  });

  it('exactly one wins in every interleaving; the other gets CONFLICT', async () => {
    for (let round = 0; round < 12; round++) {
      resetLockingDb();
      seedReadyForQc();
      const pool = await getPool();
      const ops = [
        signQc(pool, OLD, { outcome: 'PASS', rowVersion: RV }, QC_LEAD),
        reopenAction(pool, OLD, A1, { rowVersion: RV, note: 'Scratch still visible' }, OTHER_QC_LEAD),
      ];
      const settled = await Promise.allSettled(round % 2 ? ops : [...ops].reverse());
      expect(settled.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
      const lost = settled.find((s) => s.status === 'rejected');
      expect(lost && 'reason' in lost ? lost.reason : null).toMatchObject({ code: 'CONFLICT' });
      const row = checkRow();
      if (row?.status === 'QC_PASSED') {
        expect(row.qc_pdf_url).toBe(PDF);
        expect(eventsOf('ACTION_REOPENED')).toHaveLength(0);
      } else {
        expect(row).toMatchObject({ status: 'IN_PREP', qc_pdf_url: null });
        expect(eventsOf('QC_PASS')).toHaveLength(0);
      }
    }
  });
});

describe('consume: two handovers race for one QC pass', () => {
  it('different refs on the same plate: one CONSUMED; the other is uncovered with one CONSUME_FAILED naming both refs', async () => {
    seedCheck();
    const results = await Promise.all([
      consume('event:41'),
      consume('job:J-88', { kind: 'DELIVERED', actor: { mobileUserId: 'mu-3' } }),
    ]);
    expect(results.filter((r) => r.consumed)).toEqual([{ consumed: true, checkId: OLD }]);
    expect(results.filter((r) => !r.consumed)).toEqual([{ consumed: false, uncovered: true }]);
    expect(eventsOf('CONSUMED')).toHaveLength(1);
    const failed = eventsOf('CONSUME_FAILED');
    expect(failed).toHaveLength(1);
    expect(failed[0].note).toContain('event:41');
    expect(failed[0].note).toContain('job:J-88');
    expect(['event:41', 'job:J-88']).toContain(checkRow()?.consumed_ref);
  });

  it('the same ref twice (a timeout and a re-tap) is idempotent', async () => {
    seedCheck();
    const results = await Promise.all([consume('event:41'), consume('event:41')]);
    expect(results).toEqual(expect.arrayContaining([{ consumed: true, checkId: OLD }, { consumed: false, already: true }]));
    expect(eventsOf('CONSUMED')).toHaveLength(1);
    expect(eventsOf('CONSUME_FAILED')).toHaveLength(0);
    expect(checkRow()).toMatchObject({ status: 'CONSUMED', consumed_ref: 'event:41' });
  });

  it('same job at two handover points (mobile check-out, then Delivered): one CONSUMED, the second is SAME_HANDOVER and already', async () => {
    seedCheck();
    const checkOutGuard = await guardMobilePreOpen(PLATE, { jobId: 'J-77' });
    expect(checkOutGuard).toMatchObject({ ok: true, handoverRef: 'job:J-77', state: { kind: 'VALID' } });
    const delivered = async () => {
      const g = await guardMobilePreOpen(PLATE, { jobId: 'J-77' });
      if (!g.ok || !g.handoverRef) throw new Error('Delivered guard did not resolve the job key');
      return consume(g.handoverRef, { kind: 'DELIVERED', guardKind: g.state?.kind ?? null });
    };
    const checkOut = async () => {
      const r = await consume('job:J-77');
      fake.rentalEvents.push({ plate: PLATE, type: 'CHECK_OUT', bookingId: 'J-77', at: new Date('2026-11-05T09:00:00Z') });
      return r;
    };
    const results = await Promise.all([checkOut(), delivered()]);
    expect(results).toEqual(expect.arrayContaining([{ consumed: true, checkId: OLD }, { consumed: false, already: true }]));
    expect(eventsOf('CONSUMED')).toHaveLength(1);
    expect(eventsOf('CONSUME_FAILED')).toHaveLength(0);
    expect(checkRow()).toMatchObject({ status: 'CONSUMED', consumed_ref: 'job:J-77' });

    await expect(guardMobilePreOpen(PLATE, { jobId: 'J-77' })).resolves.toMatchObject({ ok: true, state: { kind: 'SAME_HANDOVER' } });
    const stranger = await guardMobilePreOpen(PLATE);
    expect(stranger.ok).toBe(false);
  });
});

describe('create racing consume on the same plate (the plate range lock)', () => {
  it('consume holds the range first: the old pass is consumed, the new check is inserted after it', async () => {
    seedCheck();
    before(MERGE, () => until(() => isLocked(PLATE_LOCK), 'the consume to lock the plate range'));
    before(CONSUME_UPDATE, () => until(() => isWaitingOn(PLATE_LOCK), 'the create to queue on the plate range'));
    const [created, consumed] = await Promise.all([ensurePreopenCheck(42), consume('event:41')]);
    expect(consumed).toEqual({ consumed: true, checkId: OLD });
    expect(created).toMatchObject({ created: true });
    expect(checkRow()?.status).toBe('CONSUMED');
    expect(eventsOf('SUPERSEDED')).toHaveLength(0);
    expect(committed('checks').find((c) => c.id !== OLD)?.status).not.toBe('LAPSED');
  });

  it('create holds the range first: the old pass is superseded and the consume sees the new check as latest (uncovered)', async () => {
    seedCheck();
    before(LOCK_LATEST, () => until(() => isLocked(PLATE_LOCK), 'the create to lock the plate range'));
    before(INSERT_CHECK, () => until(() => isWaitingOn(PLATE_LOCK), 'the consume to queue on the plate range'));
    const [created, consumed] = await Promise.all([ensurePreopenCheck(42), consume('event:41')]);
    expect(created).toMatchObject({ created: true });
    expect(consumed).toEqual({ consumed: false, uncovered: true });
    expect(checkRow()?.status).toBe('LAPSED');
    expect(eventsOf('SUPERSEDED').map((e) => e.check_id)).toEqual([OLD]);
    expect(eventsOf('CONSUMED')).toHaveLength(0);
    const fresh = committed('checks').find((c) => c.id !== OLD);
    expect(eventsOf('CONSUME_FAILED').map((e) => e.check_id)).toEqual([fresh?.id]);
  });

  it('never deadlocks in any interleaving (create locks counter → checks, consume locks checks only)', async () => {
    for (let round = 0; round < 12; round++) {
      resetLockingDb();
      seedCheck();
      const [created, consumed] = await Promise.all([ensurePreopenCheck(42), consume('event:41')]);
      expect(created).toMatchObject({ created: true });
      expect(consumed).not.toHaveProperty('error');
      expect(['CONSUMED', 'LAPSED']).toContain(checkRow()?.status);
      expect(fake.deadlocks).toBe(0);
    }
  });
});

describe('lapse racing a consume', () => {
  async function race(winner: 'consume' | 'lapse') {
    seedCheck();
    before(winner === 'consume' ? CONSUME_UPDATE : LAPSE_UPDATE, () => until(() => isWaitingOn(PLATE_LOCK), 'the loser to queue'));
    const first = winner === 'consume' ? consume('event:41') : lapsePreOpen({ plate: PLATE, ref: 'event:50' });
    await until(() => isLocked(PLATE_LOCK), 'the winner to lock the plate');
    const second = winner === 'consume' ? lapsePreOpen({ plate: PLATE, ref: 'event:50' }) : consume('event:41');
    return Promise.all([first, second]);
  }

  it('consume first: CONSUMED with one CONSUMED event and no LAPSED event', async () => {
    const [consumed, lapsed] = await race('consume');
    expect(consumed).toEqual({ consumed: true, checkId: OLD });
    expect(lapsed).toEqual({ lapsed: false });
    expect(checkRow()).toMatchObject({ status: 'CONSUMED', lapsed_at: null });
    expect(eventsOf('CONSUMED')).toHaveLength(1);
    expect(eventsOf('LAPSED')).toHaveLength(0);
  });

  it('lapse first: LAPSED with one LAPSED event and no CONSUMED event', async () => {
    const [lapsed, consumed] = await race('lapse');
    expect(lapsed).toEqual({ lapsed: true, checkId: OLD });
    expect(consumed).toEqual({ consumed: false, uncovered: true });
    expect(checkRow()).toMatchObject({ status: 'LAPSED', consumed_at: null, consumed_ref: null });
    expect(eventsOf('LAPSED')).toHaveLength(1);
    expect(eventsOf('CONSUMED')).toHaveLength(0);
  });

  it('never both, in any interleaving', async () => {
    for (let round = 0; round < 12; round++) {
      resetLockingDb();
      seedCheck();
      await Promise.all([consume('event:41'), lapsePreOpen({ plate: PLATE, ref: 'event:50' })]);
      const row = checkRow();
      const consumedEvents = eventsOf('CONSUMED').length;
      const lapsedEvents = eventsOf('LAPSED').length;
      expect(consumedEvents + lapsedEvents).toBe(1);
      expect(row?.status).toBe(consumedEvents === 1 ? 'CONSUMED' : 'LAPSED');
      expect(row?.consumed_at != null && row?.lapsed_at != null).toBe(false);
    }
  });
});

describe('workshop send double-click', () => {
  it('the claim bumps the version: the second send gets CONFLICT before a second job is opened', async () => {
    seedCheck({ status: 'IN_PREP', qc_signed_by_user_id: null, qc_signed_at: null, qc_pdf_url: null, suggested_status: null });
    seedAction();
    barrier(ACTIVE_JOB, 2); // both clicks pass the precheck on the same rowVersion
    const pool = await getPool();
    const send = () => sendToWorkshop(pool, OLD, { rowVersion: RV, actionIds: [A1], workshopName: 'Ah Seng Motor' }, CCE);
    const settled = await Promise.allSettled([send(), send()]);

    const ok = settled.filter((s) => s.status === 'fulfilled');
    expect(ok).toHaveLength(1);
    expect(ok[0] && 'value' in ok[0] ? ok[0].value.workshopJobId : null).toBe('WJ-1');
    const lost = settled.find((s) => s.status === 'rejected');
    expect(lost && 'reason' in lost ? lost.reason : null).toMatchObject({ code: 'CONFLICT' });
    expect(m.checkIn).toHaveBeenCalledTimes(1);
    expect(committed('actions')[0]).toMatchObject({ workshop_job_id: 'WJ-1', status: 'IN_PROGRESS' });
    expect(eventsOf('WORKSHOP')).toHaveLength(1);
  });
});

describe('user-driven check writes vs the plate-range writers (index-key lock order)', () => {
  // SQL Server: an UPDATE of status / qc_signed_at / consumed_at X-locks the row's key in
  // IX_fc_preopen_checks_plate. A writer that locked only the clustered row would take
  // row → index key while consume / lapse / supersede take index range → row: a 1205 cycle.
  // The locked header read therefore takes the plate range first.
  const readyForQc = () => {
    seedCheck({ status: 'READY_FOR_QC', qc_signed_by_user_id: null, qc_signed_at: null, qc_pdf_url: null, suggested_status: null });
    seedAction({ status: 'DONE', done_note: 'Polished', done_by_user_id: 5, done_at: SIGNED, verified_by_user_id: 9, verified_at: SIGNED });
  };
  /** The range writer starts once the user write holds the row; the user write updates once the other is queued. */
  const interleave = (rangeWriterFirstStatement: RegExp, userUpdate: RegExp) => {
    before(rangeWriterFirstStatement, () => until(() => isLocked(CHECK_LOCK), 'the user write to lock the check'));
    before(userUpdate, () => until(someoneQueued, 'the range writer to queue'));
  };

  it('QC pass vs consume: the pass commits, then the hand-over consumes it', async () => {
    readyForQc();
    interleave(LOCK_LATEST, QC_PASS_UPDATE);
    const pool = await getPool();
    const [passed, consumed] = await Promise.all([
      signQc(pool, OLD, { outcome: 'PASS', rowVersion: RV }, QC_LEAD),
      consume('event:41'),
    ]);
    expect(passed.status).toBe('QC_PASSED');
    expect(consumed).toEqual({ consumed: true, checkId: OLD });
    expect(checkRow()).toMatchObject({ status: 'CONSUMED', qc_pdf_url: PDF });
    expect(eventsOf('QC_PASS')).toHaveLength(1);
    expect(eventsOf('CONSUMED')).toHaveLength(1);
  });

  it('action done (→ READY_FOR_QC) vs lapse: the move commits; lapse finds no pass to lapse', async () => {
    seedCheck({ status: 'IN_PREP', qc_signed_by_user_id: null, qc_signed_at: null, qc_pdf_url: null, suggested_status: null });
    seedAction({ status: 'IN_PROGRESS' });
    interleave(LOCK_LATEST, FINISH_UPDATE);
    const pool = await getPool();
    const [moved, lapsed] = await Promise.all([
      moveAction(pool, OLD, A1, { rowVersion: RV, to: 'DONE', note: 'Polished out' }, CCE),
      lapsePreOpen({ plate: PLATE, ref: 'event:50' }),
    ]);
    expect(moved.status).toBe('READY_FOR_QC');
    expect(lapsed).toEqual({ lapsed: false });
    expect(checkRow()?.status).toBe('READY_FOR_QC');
    expect(eventsOf('LAPSED')).toHaveLength(0);
  });

  it('QC fail vs a new pre-open for the plate: the fail commits, then the new check supersedes it', async () => {
    readyForQc();
    interleave(MERGE, QC_FAIL_UPDATE);
    const pool = await getPool();
    const [failed, created] = await Promise.all([
      failQc(pool, OLD, {
        outcome: 'FAIL', rowVersion: RV, note: 'Scratch still visible on the door',
        actions: [{ category: 'BODYWORK', label: 'Re-polish the door' }],
      }, QC_LEAD),
      ensurePreopenCheck(42),
    ]);
    expect(failed.status).toBe('QC_FAILED');
    expect(created).toMatchObject({ created: true });
    expect(checkRow()?.status).toBe('LAPSED');
    expect(eventsOf('QC_FAIL')).toHaveLength(1);
    expect(eventsOf('SUPERSEDED').map((e) => e.check_id)).toEqual([OLD]);
  });
});
