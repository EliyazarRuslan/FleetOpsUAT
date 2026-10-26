import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';

type Inputs = Record<string, unknown>;
type R = Record<string, unknown>;

/** Stateful fake of the voucher row + condition rows, answering the statements by fragment. */
const m = vi.hoisted(() => ({
  calls: [] as { sql: string; inputs: Inputs; tx: boolean }[],
  events: [] as string[],
  schema: vi.fn(async () => true),
  audit: vi.fn(async (...args: unknown[]) => void args),
  conditionAudit: vi.fn(),
  voucher: null as R | null,
  conds: [] as R[],
  walkaround: [] as R[],
}));

function respond(q: string, i: Inputs): { recordset: R[]; rowsAffected: number[] } {
  const out = (recordset: R[] = [], n = 1) => ({ recordset, rowsAffected: [n] });
  if (q.includes('baseline_condition_id FROM fc_vehicle_conditions')) {
    m.events.push(`carry-lookup:${i.section_key}`);
    return out([], 0); // the locked leg has no condition row here → nothing to carry
  }
  if (q.includes(`p.kind = 'WALKAROUND'`)) {
    const ids = m.conds.filter((x) => x.voucher_id === i.voucher_id && x.section_key === i.section_key).map((x) => x.id);
    return out(m.walkaround.filter((p) => ids.includes(p.condition_id)));
  }
  if (q.includes('UPDATE fc_vehicle_conditions SET cleanliness')) {
    const c = m.conds.find((x) => x.voucher_id === i.voucher_id && x.section_key === i.section_key && x.locked_at == null);
    if (c) c.cleanliness = i.cleanliness;
    return out([], c ? 1 : 0);
  }
  if (q.includes('IF OBJECT_ID')) {
    const c = m.conds.find((x) => x.voucher_id === i.voucher_id && x.section_key === i.section_key && x.locked_at == null);
    if (c) c.locked_at = 'now';
    return out([], c ? 1 : 0);
  }
  if (q.includes('SELECT id FROM fc_vehicle_conditions')) {
    return out(m.conds.filter((x) => x.voucher_id === i.voucher_id && x.section_key === i.section_key));
  }
  if (q.includes('SELECT * FROM fc_vehicle_voucher_forms')) return out(m.voucher && m.voucher.id === i.id ? [{ ...m.voucher }] : []);
  if (q.includes('UPDATE fc_vehicle_voucher_forms')) {
    if (!m.voucher || m.voucher.status !== 'DRAFT') return out([], 0);
    if (i.signatures !== undefined) m.voucher.signatures = i.signatures;
    if (i.section_locks !== undefined) m.voucher.section_locks = i.section_locks;
    if (i.form_data !== undefined) m.voucher.form_data = i.form_data;
    return out([{ ...m.voucher }]);
  }
  throw new Error(`unexpected SQL: ${q}`);
}

vi.mock('@/lib/db', () => {
  class Request {
    inputs: Inputs = {};
    constructor(readonly tx = true) {}
    input(name: string, _t: unknown, v: unknown) { this.inputs[name] = v; return this; }
    async query(q: string) {
      m.calls.push({ sql: q, inputs: this.inputs, tx: this.tx });
      return respond(q, this.inputs);
    }
    async batch() { return { recordset: [], rowsAffected: [] }; }
  }
  class Transaction {
    begin = async () => { m.events.push('begin'); };
    commit = async () => { m.events.push('commit'); };
    rollback = async () => { m.events.push('rollback'); };
  }
  const T = (n?: number) => `T(${n})`;
  return {
    getPool: vi.fn(async () => ({ request: () => new Request(false) })),
    sql: { Transaction, Request, Int: 'Int', MAX: -1, NVarChar: T, VarChar: T },
  };
});
vi.mock('@/server/vehicleCondition/schema', () => ({ hasVehicleConditionSchema: m.schema }));
vi.mock('@/server/audit', () => ({
  logAudit: (...a: unknown[]) => { m.events.push('audit'); return m.audit(...a); },
}));
vi.mock('@/server/vehicleCondition/audit', () => ({
  auditCondition: (...a: unknown[]) => { m.events.push('condition-audit'); m.conditionAudit(...a); },
}));

import { addSignature, SectionLockedError, updateVoucherFormDataGuarded } from './lockedWrites';
import { WalkaroundIncompleteError } from './walkaroundGate';

const SIG = (slotKey: string) => ({ slotKey, name: 'Tan', url: '/uploads/sig/a.png', signedAt: '2026-10-21T01:00:00.000Z' });
const ACTOR = { mobileUserId: 'mu-1', name: 'CCR Tan' };

function voucher(extra: R = {}): R {
  return {
    id: 7, voucher_type: 'ccr-st-rental-commercial', status: 'DRAFT', job_id: null, vehicle_number: 'SNB4821K',
    company: null, form_data: JSON.stringify({ 'open.hirer': 'Tan', 'open.mileageOut': 1200, 'close.mileageIn': null }),
    signatures: '[]', section_locks: null, pdf_url: null, created_by_mobile_user: 'mu-1', created_by_name: 'CCR',
    created_at: new Date('2026-10-21T00:00:00.000Z'), updated_at: null, signed_at: null, ...extra,
  };
}
const locks = () => JSON.parse(String(m.voucher!.section_locks ?? '{}')) as Record<string, string>;

beforeEach(() => {
  vi.clearAllMocks();
  m.calls = [];
  m.events = [];
  m.schema.mockResolvedValue(true);
  m.voucher = voucher();
  m.conds = [{ id: 'cond-open', voucher_id: 7, section_key: 'open', locked_at: null }];
  m.walkaround = [];
});

const ANGLES = ['FRONT', 'REAR', 'LEFT', 'RIGHT', 'DASHBOARD', 'FUEL_GAUGE', 'INTERIOR', 'BOOT'];

describe('addSignature — walk-around set required on a check-in (damage billing)', () => {
  beforeEach(() => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    m.conds.push({ id: 'cond-close', voucher_id: 7, section_key: 'close', locked_at: null });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('refuses to sign the close leg while angles are missing, listing them; nothing is written', async () => {
    m.walkaround = ANGLES.slice(0, 6).map((angle) => ({ condition_id: 'cond-close', angle }));
    const e = await addSignature(7, SIG('close-hirer'), ACTOR).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(WalkaroundIncompleteError);
    expect(e).toMatchObject({ sectionKey: 'close', missing: ['INTERIOR', 'BOOT'], message: 'Walk-around photos missing: Interior cabin and Boot / cargo' });
    expect(m.events).toContain('rollback');
    expect(JSON.parse(String(m.voucher!.signatures))).toEqual([]);
  });

  it('no condition row on the check-in leg = every angle missing', async () => {
    m.conds = m.conds.filter((c) => c.section_key !== 'close');
    await expect(addSignature(7, SIG('close-hirer'), ACTOR)).rejects.toMatchObject({ missing: ANGLES });
  });

  it('signs once all eight are present; the check-out leg never needs them', async () => {
    expect((await addSignature(7, SIG('open-hirer'), ACTOR))?.sectionLocks).toHaveProperty('open');
    m.walkaround = ANGLES.map((angle) => ({ condition_id: 'cond-close', angle }));
    expect(await addSignature(7, SIG('close-hirer'), ACTOR)).not.toBeNull();
  });

  it('a replay of a sign that already landed is answered without the check', async () => {
    m.voucher = voucher({ signatures: JSON.stringify([{ ...SIG('close-hirer'), clientSignatureId: 'cs-1' }]) });
    expect(await addSignature(7, { ...SIG('close-hirer'), clientSignatureId: 'cs-1' }, ACTOR)).not.toBeNull();
    expect(m.calls.some((c) => c.sql.includes('WALKAROUND'))).toBe(false);
  });

  it('flag off (either flag): no check, no extra SQL — unchanged', async () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    expect(await addSignature(7, SIG('close-hirer'), ACTOR)).not.toBeNull();
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', '');
    m.voucher = voucher();
    expect(await addSignature(7, SIG('close-hirer'), ACTOR)).not.toBeNull();
    expect(m.calls.some((c) => c.sql.includes('WALKAROUND'))).toBe(false);
  });
});

describe('updateVoucherFormDataGuarded — cleanliness write-through (damage billing)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('flag on: YES / NO lands on each unlocked condition row as CLEAN / DIRTY, on the save transaction', async () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    m.conds.push({ id: 'cond-close', voucher_id: 7, section_key: 'close', locked_at: null });
    await updateVoucherFormDataGuarded(7, { 'open.cleanliness': 'YES', 'close.cleanliness': 'NO' });
    expect(m.conds.map((c) => [c.section_key, c.cleanliness])).toEqual([['open', 'CLEAN'], ['close', 'DIRTY']]);
    const writes = m.calls.filter((c) => c.sql.includes('SET cleanliness'));
    expect(writes.every((c) => c.tx)).toBe(true);
    expect(writes[0].sql).toContain('locked_at IS NULL');
  });

  it('flag on: a locked (signed) leg keeps its cleanliness', async () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    m.conds[0].locked_at = 'then';
    await updateVoucherFormDataGuarded(7, { 'open.cleanliness': 'NO' });
    expect(m.conds[0].cleanliness).toBeUndefined();
  });

  it('flag off: no condition write', async () => {
    await updateVoucherFormDataGuarded(7, { 'open.cleanliness': 'NO' });
    expect(m.calls.some((c) => c.sql.includes('SET cleanliness'))).toBe(false);
  });
});

describe('addSignature — per-leg lock', () => {
  it('locks the rental Open leg when its required hirer slot is signed (fixes the editable baseline)', async () => {
    const form = await addSignature(7, SIG('open-hirer'), ACTOR);
    expect(form?.sectionLocks).toEqual({ open: expect.any(String) });
    expect(Object.keys(locks())).toEqual(['open']);
    expect(m.conds[0].locked_at).toBe('now');
    // Voucher row first under UPDLOCK, HOLDLOCK; lockSection on the tx before the voucher UPDATE.
    const sqls = m.calls.map((c) => c.sql);
    expect(sqls[0]).toMatch(/FROM fc_vehicle_voucher_forms WITH \(UPDLOCK, HOLDLOCK\)/);
    const lockIdx = sqls.findIndex((q) => q.includes('IF OBJECT_ID'));
    const updIdx = sqls.findIndex((q) => q.includes('UPDATE fc_vehicle_voucher_forms'));
    expect(lockIdx).toBeGreaterThan(0);
    expect(updIdx).toBeGreaterThan(lockIdx);
    expect(m.calls.filter((c) => !c.tx).map((c) => c.sql)).toEqual([]);
  });

  it('audits CONDITION_LOCK and VOUCHER_SECTION_LOCKED only after commit', async () => {
    await addSignature(7, SIG('open-hirer'), ACTOR);
    // carry: the close leg inherits the open leg's damage inside the same tx (regression, see store.write carryBaselineMarks).
    expect(m.events).toEqual(['begin', 'carry-lookup:open', 'commit', 'condition-audit', 'audit']);
    expect(m.conditionAudit).toHaveBeenCalledWith('CONDITION_LOCK', ACTOR, { conditionId: 'cond-open', voucherId: 7, sectionKey: 'open' });
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ fieldName: 'VOUCHER_SECTION_LOCKED', recordId: '7', userEmail: 'mobile:mu-1' }));
  });

  it('regression: only a leg named as baselineFrom carries; the carry runs after the leg\'s own lock', async () => {
    await addSignature(7, SIG('open-hirer'), ACTOR);
    const isCarry = (q: string) => q.includes('baseline_condition_id FROM fc_vehicle_conditions');
    const order = m.calls.map((c) => (isCarry(c.sql) ? 'carry' : c.sql.includes('IF OBJECT_ID') ? 'lock' : null)).filter(Boolean);
    expect(order).toEqual(['lock', 'carry']);
    const carry = m.calls.find((c) => isCarry(c.sql))!;
    expect(carry.tx).not.toBe(false); // on the sign's transaction, not the bare pool
    expect(carry.inputs).toMatchObject({ voucher_id: 7, section_key: 'open' });
    m.events.length = 0;
    await addSignature(7, SIG('close-hirer'), ACTOR);
    expect(m.events.filter((e) => e.startsWith('carry'))).toEqual([]);
  });

  it('no condition row → section still locks, no CONDITION_LOCK audit', async () => {
    m.conds = [];
    await addSignature(7, SIG('open-hirer'), null);
    expect(Object.keys(locks())).toEqual(['open']);
    expect(m.conditionAudit).not.toHaveBeenCalled();
    expect(m.audit).toHaveBeenCalledTimes(1);
  });

  it('an optional slot alone does not lock; existing locks are preserved on later legs', async () => {
    await addSignature(7, SIG('open-ccr'));
    expect(locks()).toEqual({});
    m.voucher = voucher({ signatures: JSON.stringify([SIG('open-hirer')]), section_locks: JSON.stringify({ open: '2026-10-20T00:00:00.000Z' }) });
    await addSignature(7, SIG('close-hirer'));
    expect(locks()).toEqual({ open: '2026-10-20T00:00:00.000Z', close: expect.any(String) });
  });

  it('allows the first signature of an optional slot in a locked leg', async () => {
    m.voucher = voucher({ signatures: JSON.stringify([SIG('open-hirer')]), section_locks: JSON.stringify({ open: 'x' }) });
    const form = await addSignature(7, SIG('open-ccr'));
    expect(form?.signatures.map((s) => s.slotKey)).toEqual(['open-hirer', 'open-ccr']);
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('re-signing a slot of a locked leg → SectionLockedError, rolled back, nothing written', async () => {
    m.voucher = voucher({ signatures: JSON.stringify([SIG('open-hirer')]), section_locks: JSON.stringify({ open: 'x' }) });
    const err = await addSignature(7, SIG('open-hirer')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SectionLockedError);
    expect((err as SectionLockedError).sections).toEqual(['open']);
    expect(m.events).toEqual(['begin', 'rollback']);
    expect(m.calls.some((c) => c.sql.includes('UPDATE fc_vehicle_voucher_forms'))).toBe(false);
  });

  it('replay of the same clientSignatureId ×3: one signature, no re-lock audit, even after the leg locked', async () => {
    const input = { ...SIG('open-hirer'), clientSignatureId: '33333333-3333-4333-8333-333333333333' };
    const first = await addSignature(7, input, ACTOR);
    const again = [await addSignature(7, input, ACTOR), await addSignature(7, input, ACTOR)];
    expect(first?.signatures).toHaveLength(1);
    expect(first?.signatures[0].clientSignatureId).toBe(input.clientSignatureId);
    expect(again.map((f) => f?.signatures.length)).toEqual([1, 1]);
    expect(m.calls.filter((c) => c.sql.includes('UPDATE fc_vehicle_voucher_forms'))).toHaveLength(1);
    expect(m.audit).toHaveBeenCalledTimes(1);
  });

  it('records the sign-time PNG hash on the signature entry (M1)', async () => {
    const sha256 = 'a'.repeat(64);
    const form = await addSignature(7, { ...SIG('open-hirer'), sha256 }, ACTOR);
    expect(form?.signatures[0].sha256).toBe(sha256);
  });

  it('replay is idempotent on the pre-migration path too', async () => {
    m.schema.mockResolvedValue(false);
    const input = { ...SIG('open-hirer'), clientSignatureId: '44444444-4444-4444-8444-444444444444' };
    await addSignature(7, input);
    await addSignature(7, input);
    expect(m.calls.filter((c) => c.sql.includes('UPDATE fc_vehicle_voucher_forms'))).toHaveLength(1);
  });

  it('non-rental template locks its section when its required slot is signed', async () => {
    m.voucher = voucher({ voucher_type: 'spare-key-undertaking', form_data: '{}' });
    m.conds = [];
    const form = await addSignature(7, SIG('hirer-signature'));
    expect(Object.keys(form?.sectionLocks ?? {})).toHaveLength(1);
  });

  it('null for a non-DRAFT voucher; unknown slot still throws', async () => {
    m.voucher = voucher({ status: 'SIGNED' });
    expect(await addSignature(7, SIG('open-hirer'))).toBeNull();
    m.voucher = voucher();
    await expect(addSignature(7, SIG('ghost'))).rejects.toThrow(/Unknown signature slot/);
  });

  it('without the condition schema: no tx, no section_locks, no lockSection, no audit', async () => {
    m.schema.mockResolvedValue(false);
    const form = await addSignature(7, SIG('open-hirer'), ACTOR);
    expect(form?.signatures).toHaveLength(1);
    expect(m.events).toEqual([]);
    expect(m.calls.every((c) => !c.tx)).toBe(true);
    expect(m.calls.some((c) => c.sql.includes('section_locks') || c.sql.includes('IF OBJECT_ID'))).toBe(false);
    expect(m.conds[0].locked_at).toBeNull();
  });
});

describe('trigger safety', () => {
  it('every write returns its row via OUTPUT INSERTED.id INTO a table variable + re-select, never a bare OUTPUT', async () => {
    await addSignature(7, SIG('open-hirer'));
    await updateVoucherFormDataGuarded(7, { 'close.mileageIn': 1 });
    m.schema.mockResolvedValue(false);
    await addSignature(7, SIG('close-hirer'));
    await updateVoucherFormDataGuarded(7, { 'close.mileageIn': 2 });
    const writes = m.calls.filter((c) => c.sql.includes('UPDATE fc_vehicle_voucher_forms'));
    expect(writes).toHaveLength(4);
    for (const w of writes) {
      expect(w.sql).toMatch(/DECLARE @out TABLE[\s\S]*OUTPUT INSERTED\.id INTO @out[\s\S]*SELECT v\.\* FROM fc_vehicle_voucher_forms v INNER JOIN @out/);
      expect(w.sql).not.toMatch(/OUTPUT INSERTED\.\*|OUTPUT INSERTED\.[a-z_]+,/);
    }
  });
});

describe('updateVoucherFormDataGuarded', () => {
  const lockedOpen = () => voucher({ section_locks: JSON.stringify({ open: 'x' }) });

  it('strict: rejects a changed key (incl. .detail) of a locked leg', async () => {
    m.voucher = lockedOpen();
    expect(await updateVoucherFormDataGuarded(7, { 'open.hirer': 'Lim' }, 'strict')).toEqual({ status: 'section-locked', sections: ['open'] });
    expect(await updateVoucherFormDataGuarded(7, { 'open.tyres.detail': 'gone' }, 'strict')).toEqual({ status: 'section-locked', sections: ['open'] });
    expect(m.calls.some((c) => c.sql.includes('UPDATE'))).toBe(false);
  });

  it('accepts a full-form payload with unchanged locked keys, and keeps locked keys the payload omits', async () => {
    m.voucher = lockedOpen();
    const full = await updateVoucherFormDataGuarded(7, { 'open.hirer': 'Tan', 'open.mileageOut': 1200, 'close.mileageIn': 1500 });
    expect(full.status).toBe('ok');
    const stripped = await updateVoucherFormDataGuarded(7, { 'close.mileageIn': 1600 });
    expect(stripped.status === 'ok' && stripped.form.formData).toEqual({ 'close.mileageIn': 1600, 'open.hirer': 'Tan', 'open.mileageOut': 1200 });
    expect(m.calls[0].sql).toMatch(/WITH \(UPDLOCK, HOLDLOCK\)/);
  });

  it('race (strict): sign locks the leg, then a stale PATCH that still edits it → section-locked', async () => {
    await addSignature(7, SIG('open-hirer'));
    const stale = { 'open.hirer': 'Tan', 'open.mileageOut': 999, 'close.mileageIn': null };
    expect(await updateVoucherFormDataGuarded(7, stale, 'strict')).toEqual({ status: 'section-locked', sections: ['open'] });
    expect(JSON.parse(String(m.voucher!.form_data))['open.mileageOut']).toBe(1200);
  });

  it('replay after sign (autosave, the default): locked changes dropped, unlocked edits saved, legs reported', async () => {
    await addSignature(7, SIG('open-hirer'));
    const queued = { 'open.hirer': 'Lim', 'open.mileageOut': 999, 'close.mileageIn': 1500 };
    const r = await updateVoucherFormDataGuarded(7, queued);
    expect(r).toMatchObject({ status: 'ok', droppedSections: ['open'] });
    expect(JSON.parse(String(m.voucher!.form_data))).toEqual({ 'open.hirer': 'Tan', 'open.mileageOut': 1200, 'close.mileageIn': 1500 });
  });

  it('autosave with nothing locked changed → droppedSections empty', async () => {
    m.voucher = lockedOpen();
    expect(await updateVoucherFormDataGuarded(7, { 'close.mileageIn': 1 }, 'autosave')).toMatchObject({ status: 'ok', droppedSections: [] });
  });

  it('not-draft when the voucher left DRAFT', async () => {
    m.voucher = voucher({ status: 'SIGNED' });
    expect(await updateVoucherFormDataGuarded(7, {})).toEqual({ status: 'not-draft' });
  });

  it('without the schema: plain replace, no lock read', async () => {
    m.schema.mockResolvedValue(false);
    m.voucher = lockedOpen();
    const r = await updateVoucherFormDataGuarded(7, { 'open.hirer': 'Lim' });
    expect(r.status).toBe('ok');
    expect(m.calls.map((c) => c.sql).some((q) => q.includes('UPDLOCK'))).toBe(false);
    expect(m.events).toEqual([]);
  });
});
