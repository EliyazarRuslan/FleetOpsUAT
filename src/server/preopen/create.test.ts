import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConditionDetailDto } from '@/server/vehicleCondition/rows';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import { callsMatching, db, onSql, resetDb, sqlError } from '../damageBilling/__fixtures__/fakeDb';

const m = vi.hoisted(() => ({
  flag: vi.fn(),
  hasSchema: vi.fn(),
  getVoucher: vi.fn(),
  getConditions: vi.fn(),
  getNumber: vi.fn(),
  getPool: vi.fn(),
  getReadPool: vi.fn(),
  derive: vi.fn(),
}));

vi.mock('@/lib/db', async () => {
  const fake = (await import('../damageBilling/__fixtures__/fakeDb')).dbModule;
  m.getPool.mockImplementation(fake.getPool);
  m.getReadPool.mockImplementation(fake.getReadPool);
  return { ...fake, getPool: m.getPool, getReadPool: m.getReadPool };
});
vi.mock('@/lib/preopen/flag', () => ({ preopenQcEnabled: m.flag }));
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({ getVoucherFormWithOwner: m.getVoucher }));
vi.mock('@/server/vehicleCondition/store.read', () => ({ getConditionsForVoucherStaff: m.getConditions }));
vi.mock('@/server/appSettings', () => ({ getNumberSetting: m.getNumber }));
vi.mock('@/lib/preopen/derive', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/preopen/derive')>();
  m.derive.mockImplementation(real.deriveActions);
  return { ...real, deriveActions: m.derive };
});

import { ensurePreopenCheck } from './create';

const SIGNED_AT = '2026-11-04T09:30:00.000Z';

function voucher(over: Partial<VehicleVoucherForm> = {}): VehicleVoucherForm {
  return {
    id: 42, voucherNo: 'VF-000042', voucherType: 'pre-open-check', status: 'SIGNED', jobId: null,
    vehicleNumber: ' sbz 1234 a ', company: null,
    formData: { 'kit.jack': 'MISSING', 'action-items.item1': 'Replace wiper blade' },
    signatures: [], pdfUrl: '/api/uploads/v.pdf', createdByName: 'Field Ong', createdAt: SIGNED_AT,
    updatedAt: null, signedAt: SIGNED_AT, ...over,
  } as VehicleVoucherForm;
}

function condition(over: Partial<ConditionDetailDto> = {}): ConditionDetailDto {
  return {
    id: 'cond-1', voucherId: 42, sectionKey: 'bodywork', role: 'CHECKLIST', vehicleNumber: 'SBZ1234A',
    diagramType: 'CAR',
    marks: [
      { id: 'mk-1', view: 'TOP', x: 0.1, y: 0.2, zone: null, damageType: 'SCRATCH', severity: 'MINOR', note: '', status: 'NEW', baselineMarkId: null, createdAt: null },
      { id: 'mk-old', view: 'TOP', x: 0.3, y: 0.2, zone: null, damageType: 'DENT', severity: 'MINOR', note: '', status: 'PRE_EXISTING', baselineMarkId: null, createdAt: null },
    ],
    photos: [],
    ...over,
  } as ConditionDetailDto;
}

const CHECK_LOOKUP = /SELECT id FROM fc_preopen_checks WHERE voucher_id = @voucher_id/;
const MERGE = /MERGE fc_preopen_check_counters/;
const INSERT_CHECK = /INSERT INTO fc_preopen_checks/;
const INSERT_ACTION = /INSERT INTO fc_preopen_actions/;
const INSERT_EVENT = /INSERT INTO fc_preopen_events/;
const SUPERSEDE = /UPDATE c SET status = 'LAPSED'/;
const NEWER = /SELECT TOP 1 c\.id, c\.ref FROM fc_preopen_checks/;

const sqlIndex = (re: RegExp): number => db.calls.findIndex((c) => re.test(c.sql));
const wrote = (): boolean => db.calls.some((c) => /INSERT|UPDATE|MERGE/.test(c.sql));

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  resetDb();
  m.flag.mockReturnValue(true);
  m.hasSchema.mockResolvedValue(true);
  m.getVoucher.mockResolvedValue({ form: voucher(), createdByMobileUser: 'mu-7' });
  m.getConditions.mockResolvedValue([condition()]);
  m.getNumber.mockImplementation(async (key: string) => (key === 'preopen.tyre_max_age_years' ? 6 : 3.5));
  onSql(MERGE, [{ yr: 2026, last_no: 7 }]);
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => consoleError.mockRestore());

describe('ensurePreopenCheck — off paths', () => {
  it('flag off: OFF with no pool call and no read at all', async () => {
    m.flag.mockReturnValue(false);
    await expect(ensurePreopenCheck(42)).resolves.toEqual({ created: false, reason: 'OFF' });
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.hasSchema).not.toHaveBeenCalled();
    expect(m.getVoucher).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });

  it('schema absent: NO_SCHEMA, voucher never read, nothing written', async () => {
    m.hasSchema.mockResolvedValue(false);
    await expect(ensurePreopenCheck(42)).resolves.toEqual({ created: false, reason: 'NO_SCHEMA' });
    expect(m.getVoucher).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
    expect(db.begins).toBe(0);
  });
});

describe('ensurePreopenCheck — voucher checks', () => {
  it.each([
    ['another voucher type', { form: voucher({ voucherType: 'rental' as VehicleVoucherForm['voucherType'] }), createdByMobileUser: 'mu-7' }],
    ['a draft voucher', { form: voucher({ status: 'DRAFT', signedAt: null }), createdByMobileUser: 'mu-7' }],
    ['a void voucher', { form: voucher({ status: 'VOID' }), createdByMobileUser: 'mu-7' }],
    ['a missing voucher', null],
  ])('%s: NOT_APPLICABLE with no write', async (_label, found) => {
    m.getVoucher.mockResolvedValue(found);
    await expect(ensurePreopenCheck(42)).resolves.toEqual({ created: false, reason: 'NOT_APPLICABLE' });
    expect(wrote()).toBe(false);
    expect(db.begins).toBe(0);
    expect(m.derive).not.toHaveBeenCalled();
  });

  it('a voucher with no plate anywhere: NOT_APPLICABLE, nothing written', async () => {
    m.getVoucher.mockResolvedValue({ form: voucher({ vehicleNumber: '  ' }), createdByMobileUser: 'mu-7' });
    m.getConditions.mockResolvedValue([]);
    await expect(ensurePreopenCheck(42)).resolves.toEqual({ created: false, reason: 'NOT_APPLICABLE' });
    expect(db.begins).toBe(0);
    expect(wrote()).toBe(false);
  });
});

describe('ensurePreopenCheck — happy path', () => {
  it('creates the check, its derived actions and a CREATED event in one transaction', async () => {
    const out = await ensurePreopenCheck(42);
    expect(out).toEqual({ created: true, checkId: expect.any(String), ref: 'POC-2026-00007' });
    if (!out.created) throw new Error('expected created');
    expect(db.begins).toBe(1);
    expect(db.commits).toBe(1);
    expect(db.rollbacks).toBe(0);

    const [check] = callsMatching(INSERT_CHECK);
    expect(check.tx).toBe(true);
    expect(check.inputs).toEqual({
      id: out.checkId, ref: 'POC-2026-00007', voucher_id: 42, condition_id: 'cond-1', vehicle_number: 'SBZ1234A',
      status: 'SUBMITTED', submitted_by: 'mu-7', submitted_by_name: 'Field Ong', submitted_at: new Date(SIGNED_AT),
    });
    expect(check.sql).toMatch(/CASE WHEN @status = 'LAPSED' THEN GETDATE\(\) END/);

    const actions = callsMatching(INSERT_ACTION);
    expect(actions.every((c) => c.tx && c.inputs.check_id === out.checkId && c.inputs.source === 'DERIVED')).toBe(true);
    expect(actions.map((c) => [c.inputs.field_ref, c.inputs.category, c.inputs.sort, c.inputs.mark_ids])).toEqual([
      ['mark:coarse', 'BODYWORK', 0, '["mk-1"]'],
      ['field:kit.jack', 'KIT', 1, '[]'],
      ['item:1', 'OTHER', 2, '[]'],
    ]);
    expect(new Set(actions.map((c) => c.inputs.id)).size).toBe(3);

    const [created] = callsMatching(INSERT_EVENT);
    expect(created.inputs).toMatchObject({
      check_id: out.checkId, vehicle_number: 'SBZ1234A', kind: 'CREATED', to_value: 'POC-2026-00007', actor_mobile_user_id: 'mu-7',
    });
  });

  it('honours the lock order: counter → check rows → action rows → events', async () => {
    await ensurePreopenCheck(42);
    const order = [MERGE, NEWER, INSERT_CHECK, SUPERSEDE, INSERT_ACTION, INSERT_EVENT].map(sqlIndex);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const lastAction = db.calls.map((c) => c.sql).findLastIndex((s) => INSERT_ACTION.test(s));
    expect(lastAction).toBeLessThan(sqlIndex(INSERT_EVENT));
  });

  it('derives from the bodywork condition, the settings and the signed time', async () => {
    await ensurePreopenCheck(42);
    expect(m.getConditions).toHaveBeenCalledWith(42);
    expect(m.derive).toHaveBeenCalledTimes(1);
    const input = m.derive.mock.calls[0][0];
    expect(input).toMatchObject({
      diagramType: 'CAR',
      now: new Date(SIGNED_AT),
      settings: { tyreMaxAgeYears: 6, treadReplaceMm: 3.5 },
      formData: voucher().formData,
    });
    expect(input.marks.map((mk: { id: string }) => mk.id)).toEqual(['mk-1', 'mk-old']);
  });

  it('a check with no derived action goes straight to READY_FOR_QC', async () => {
    m.getVoucher.mockResolvedValue({ form: voucher({ formData: {} }), createdByMobileUser: 'mu-7' });
    m.getConditions.mockResolvedValue([condition({ marks: [] })]);
    await ensurePreopenCheck(42);
    expect(callsMatching(INSERT_CHECK)[0].inputs.status).toBe('READY_FOR_QC');
    expect(callsMatching(INSERT_ACTION)).toHaveLength(0);
  });

  it('no condition (orphan voucher): condition_id NULL, the voucher plate, form-derived actions only', async () => {
    m.getConditions.mockResolvedValue([]);
    const out = await ensurePreopenCheck(42);
    expect(out.created).toBe(true);
    const [check] = callsMatching(INSERT_CHECK);
    expect(check.inputs.condition_id).toBeNull();
    expect(check.inputs.vehicle_number).toBe('SBZ1234A');
    expect(callsMatching(INSERT_ACTION).map((c) => c.inputs.field_ref)).toEqual(['field:kit.jack', 'item:1']);
  });

  it('ignores a condition that is not the bodywork section', async () => {
    m.getConditions.mockResolvedValue([condition({ id: 'cond-x', sectionKey: 'other' })]);
    await ensurePreopenCheck(42);
    expect(callsMatching(INSERT_CHECK)[0].inputs.condition_id).toBeNull();
  });
});

describe('ensurePreopenCheck — superseding (owner decision Q4)', () => {
  it('lapses every older open or unconsumed passed check of the plate in the same transaction', async () => {
    onSql(SUPERSEDE, [{ id: 'old-1', from_status: 'IN_PREP' }, { id: 'old-2', from_status: 'QC_PASSED' }]);
    const out = await ensurePreopenCheck(42);
    if (!out.created) throw new Error('expected created');

    const [update] = callsMatching(SUPERSEDE);
    expect(update.tx).toBe(true);
    expect(update.inputs).toEqual({ plate: 'SBZ1234A', check_id: out.checkId, submitted_at: new Date(SIGNED_AT) });
    expect(update.sql).toMatch(/c\.status IN \('SUBMITTED','IN_PREP','READY_FOR_QC','QC_FAILED','QC_PASSED'\)/);
    expect(update.sql).toMatch(/c\.consumed_at IS NULL AND c\.lapsed_at IS NULL/);
    expect(update.sql).toMatch(/c\.vehicle_number = @plate AND c\.id <> @check_id AND c\.submitted_at <= @submitted_at/);
    expect(update.sql).toMatch(/lapsed_at = GETDATE\(\)/);
    expect(update.sql).toMatch(/WITH \(UPDLOCK, HOLDLOCK\)/);
    expect(update.sql).not.toMatch(/fc_preopen_actions/);

    const superseded = callsMatching(INSERT_EVENT).filter((c) => c.inputs.kind === 'SUPERSEDED');
    expect(superseded.map((c) => c.inputs)).toEqual([
      expect.objectContaining({ check_id: 'old-1', vehicle_number: 'SBZ1234A', from_value: 'IN_PREP', to_value: 'LAPSED', note: 'Superseded by POC-2026-00007', actor_mobile_user_id: 'mu-7' }),
      expect.objectContaining({ check_id: 'old-2', from_value: 'QC_PASSED', to_value: 'LAPSED', note: 'Superseded by POC-2026-00007' }),
    ]);
    expect(superseded.every((c) => c.tx)).toBe(true);
    expect(db.commits).toBe(1);
  });

  it('nothing older: no SUPERSEDED event', async () => {
    await ensurePreopenCheck(42);
    expect(callsMatching(INSERT_EVENT).map((c) => c.inputs.kind)).toEqual(['CREATED']);
  });

  it('probes for a check of the plate signed later, locked, inside the transaction (any status)', async () => {
    await ensurePreopenCheck(42);
    const [probe] = callsMatching(NEWER);
    expect(probe.tx).toBe(true);
    expect(probe.inputs).toEqual({ plate: 'SBZ1234A', submitted_at: new Date(SIGNED_AT) });
    expect(probe.sql).toMatch(/WITH \(UPDLOCK, HOLDLOCK\)/);
    expect(probe.sql).toMatch(/c\.vehicle_number = @plate AND c\.submitted_at > @submitted_at/);
    expect(probe.sql).not.toMatch(/c\.status/);
    expect(probe.sql).toMatch(/ORDER BY c\.submitted_at DESC/);
  });

  it('out of order: a check signed BEFORE an existing live check is created LAPSED, superseded by the newer ref', async () => {
    // Voucher B (signed later) already has its check; voucher A's create arrives after it.
    onSql(NEWER, [{ id: 'chk-b', ref: 'POC-2026-00006' }]);
    const out = await ensurePreopenCheck(42);
    expect(out).toEqual({ created: true, checkId: expect.any(String), ref: 'POC-2026-00007' });
    if (!out.created) throw new Error('expected created');

    const [check] = callsMatching(INSERT_CHECK);
    expect(check.inputs.status).toBe('LAPSED');
    expect(check.inputs.id).toBe(out.checkId);
    expect(callsMatching(INSERT_ACTION)).toHaveLength(3);

    const events = callsMatching(INSERT_EVENT).map((c) => c.inputs);
    expect(events).toEqual([
      expect.objectContaining({ check_id: out.checkId, kind: 'CREATED', to_value: 'POC-2026-00007' }),
      expect.objectContaining({
        check_id: out.checkId, vehicle_number: 'SBZ1234A', kind: 'SUPERSEDED', from_value: 'SUBMITTED', to_value: 'LAPSED',
        note: 'Superseded by POC-2026-00006', actor_mobile_user_id: 'mu-7',
      }),
    ]);
    // The newer check is never touched: only rows signed at or before this one are lapsed.
    expect(events.some((e) => e.check_id === 'chk-b')).toBe(false);
    expect(callsMatching(SUPERSEDE)[0].sql).toMatch(/c\.submitted_at <= @submitted_at/);
    expect(db.commits).toBe(1);
  });

  it('out of order with no derived action: the SUPERSEDED event starts from READY_FOR_QC', async () => {
    m.getVoucher.mockResolvedValue({ form: voucher({ formData: {} }), createdByMobileUser: 'mu-7' });
    m.getConditions.mockResolvedValue([condition({ marks: [] })]);
    onSql(NEWER, [{ id: 'chk-b', ref: 'POC-2026-00006' }]);
    await ensurePreopenCheck(42);
    expect(callsMatching(INSERT_CHECK)[0].inputs.status).toBe('LAPSED');
    const superseded = callsMatching(INSERT_EVENT).filter((c) => c.inputs.kind === 'SUPERSEDED');
    expect(superseded.map((c) => c.inputs.from_value)).toEqual(['READY_FOR_QC']);
  });

  it('out of order still lapses checks signed before it', async () => {
    onSql(NEWER, [{ id: 'chk-b', ref: 'POC-2026-00006' }]);
    onSql(SUPERSEDE, [{ id: 'old-1', from_status: 'IN_PREP' }]);
    const out = await ensurePreopenCheck(42);
    if (!out.created) throw new Error('expected created');
    const superseded = callsMatching(INSERT_EVENT).filter((c) => c.inputs.kind === 'SUPERSEDED').map((c) => c.inputs.check_id);
    expect(superseded).toEqual([out.checkId, 'old-1']);
  });
});

describe('ensurePreopenCheck — idempotency', () => {
  it('replay fast path: an existing check returns EXISTS before deriving or opening a transaction', async () => {
    onSql(CHECK_LOOKUP, [{ id: 'chk-9' }]);
    await expect(ensurePreopenCheck(42)).resolves.toEqual({ created: false, reason: 'EXISTS', checkId: 'chk-9' });
    expect(callsMatching(CHECK_LOOKUP)[0]).toMatchObject({ tx: false, inputs: { voucher_id: 42 } });
    expect(db.begins).toBe(0);
    expect(wrote()).toBe(false);
    expect(m.derive).not.toHaveBeenCalled();
    expect(m.getConditions).not.toHaveBeenCalled();
    expect(m.getNumber).not.toHaveBeenCalled();
  });

  it('race: a unique violation on voucher_id rolls back, re-reads on the write pool and returns EXISTS — nothing superseded', async () => {
    let lookups = 0;
    onSql(CHECK_LOOKUP, () => (lookups++ === 0 ? [] : [{ id: 'chk-winner' }]));
    onSql(INSERT_CHECK, sqlError(2627));
    onSql(SUPERSEDE, [{ id: 'old-1', from_status: 'IN_PREP' }]);
    await expect(ensurePreopenCheck(42)).resolves.toEqual({ created: false, reason: 'EXISTS', checkId: 'chk-winner' });
    expect(db.rollbacks).toBe(1);
    expect(db.commits).toBe(0);
    expect(callsMatching(SUPERSEDE)).toHaveLength(0);
    expect(callsMatching(INSERT_EVENT)).toHaveLength(0);
    expect(m.getPool.mock.invocationCallOrder.at(-1)).toBeGreaterThan(m.getReadPool.mock.invocationCallOrder[0]);
    expect(lookups).toBe(2);
  });

  it('a unique violation with no winner to re-read is rethrown', async () => {
    const boom = sqlError(2601);
    onSql(INSERT_CHECK, boom);
    await expect(ensurePreopenCheck(42)).rejects.toBe(boom);
    expect(db.rollbacks).toBe(1);
  });
});

describe('ensurePreopenCheck — rollback', () => {
  it('an action INSERT failure rolls the whole create back (the ref is not consumed)', async () => {
    const boom = new Error('insert failed');
    onSql(INSERT_ACTION, boom);
    await expect(ensurePreopenCheck(42)).rejects.toBe(boom);
    expect(db.begins).toBe(1);
    expect(db.rollbacks).toBe(1);
    expect(db.commits).toBe(0);
    expect(callsMatching(INSERT_EVENT)).toHaveLength(0);
  });

  it('a counter failure propagates and rolls back', async () => {
    onSql(MERGE, sqlError(547));
    await expect(ensurePreopenCheck(42)).rejects.toMatchObject({ code: 'SEQUENCE_EXHAUSTED' });
    expect(db.rollbacks).toBe(1);
    expect(callsMatching(INSERT_CHECK)).toHaveLength(0);
  });
});
