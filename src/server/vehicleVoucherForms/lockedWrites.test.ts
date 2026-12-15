import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';

type Inputs = Record<string, unknown>;
type R = Record<string, unknown>;

/** Stateful fake of the voucher row + condition rows, answering the statements by fragment. */
const m = vi.hoisted(() => ({
  calls: [] as { sql: string; inputs: Inputs; tx: boolean }[],
  events: [] as string[],
  draftIds: [7],
  agreement: 'N' as string | null,
  ready: vi.fn(async () => true),
  schema: vi.fn(async () => true),
  audit: vi.fn(async (...args: unknown[]) => void args),
  conditionAudit: vi.fn(),
  voucher: null as R | null,
  conds: [] as R[],
  walkaround: [] as R[],
  optionalTemplate: {
    id: 'rental-st-passenger', title: 'Inline', shortTitle: 'Inline', category: 'RENTAL', vehicleClass: 'PASSENGER',
    legs: 'sequential', footnotes: [], screenFootnotes: [],
    sections: [
      { key: 'details', title: 'Details', fields: [], signatures: [] },
      { key: 'open', title: 'Open', fields: [], signatures: [
        { key: 'open-hirer', label: 'Hirer', signer: 'CUSTOMER', required: true },
        { key: 'open-ccr', label: 'CCR', signer: 'STAFF', required: false },
      ] },
      { key: 'close', title: 'Close', fields: [], signatures: [{ key: 'close-hirer', label: 'Hirer', signer: 'CUSTOMER', required: true }] },
    ],
  },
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
  if (q.includes('SELECT id, odometer_km, fuel_eighths, battery_pct FROM fc_vehicle_conditions')) {
    return out(m.conds.filter((x) => x.voucher_id === i.voucher_id && x.section_key === i.section_key));
  }
  if (q.includes('SELECT id FROM fc_vehicle_voucher_forms')) return out(m.draftIds.map(id => ({ id })));
  if (q.includes('SELECT vehicle_number, agreement_no FROM fc_detailing_jobs')) {
    return out([{ vehicle_number: 'snb 4821k', agreement_no: m.agreement }]);
  }
  if (q.includes('SELECT * FROM fc_vehicle_voucher_forms') && i.id === 8) throw new Error('lock failed');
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
    getReadPool: vi.fn(async () => ({ request: () => new Request(false) })),
    getPool: vi.fn(async () => ({ request: () => new Request(false) })),
    sql: { Transaction, Request, Int: 'Int', MAX: -1, NVarChar: T, VarChar: T },
  };
});
vi.mock('@/server/detailing/agreementColumns', () => ({ agreementColumnsReady: m.ready }));
vi.mock('@/server/vehicleCondition/schema', () => ({ hasVehicleConditionSchema: m.schema }));
vi.mock('@/server/audit', () => ({
  logAudit: (...a: unknown[]) => { m.events.push('audit'); return m.audit(...a); },
}));
vi.mock('@/server/vehicleCondition/audit', () => ({
  auditCondition: (...a: unknown[]) => { m.events.push('condition-audit'); m.conditionAudit(...a); },
}));

// No registered template has an optional signature slot; this id resolves to one that does (required
// open-hirer + optional open-ccr in `open`, required close-hirer in `close`, slot-less `details`).
vi.mock('./voucherRows', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./voucherRows')>();
  return { ...actual, findTemplate: (id: string) => (id === 'inline-optional' ? m.optionalTemplate : actual.findTemplate(id)) };
});

import { propagateAgreementToDraftVouchers } from './jobAgreement';
import { findVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { addSignature, SectionLockedError, updateVoucherFormDataGuarded } from './lockedWrites';
import { StageIncompleteError } from './stageSignGate';
import { WalkaroundIncompleteError } from './walkaroundGate';

const SIG = (slotKey: string) => ({ slotKey, name: 'Tan', url: '/uploads/sig/a.png', signedAt: '2026-10-21T01:00:00.000Z' });
const ACTOR = { mobileUserId: 'mu-1', name: 'CCR Tan' };

/** Every required answer of every section — a sign reaches the lock logic. */
const answersFor = (typeId: string): Record<string, unknown> => Object.fromEntries(
  findVoucherTemplate(typeId)!.sections.flatMap((s) => s.fields.filter((f) => f.required).map((f) => [`${s.key}.${f.key}`, f.kind === 'checkbox' ? true : 'Yes'])),
);
const ANSWERS = answersFor('rental-st-commercial');
const answersOf = (section: string) => Object.fromEntries(Object.entries(ANSWERS).filter(([k]) => k.startsWith(`${section}.`)));
/** A condition row with an odometer and a fuel level — enough to sign its stage. */
const READINGS = { odometer_km: 1500, fuel_eighths: 6, battery_pct: null };
const cond = (sectionKey: string, extra: R = {}): R => ({ id: `cond-${sectionKey}`, voucher_id: 7, section_key: sectionKey, locked_at: null, ...READINGS, ...extra });

function voucher(extra: R = {}): R {
  return {
    id: 7, voucher_type: 'rental-st-commercial', status: 'DRAFT', job_id: null, vehicle_number: 'SNB4821K',
    company: null, form_data: JSON.stringify({ ...ANSWERS, 'open.staff': 'Tan', 'open.remoteKeySet': 'Qty 2', 'close.exteriorRemarks': null }),
    signatures: '[]', section_locks: null, pdf_url: null, created_by_mobile_user: 'mu-1', created_by_name: 'CCR',
    created_at: new Date('2026-10-21T00:00:00.000Z'), updated_at: null, signed_at: null, ...extra,
  };
}
const locks = () => JSON.parse(String(m.voucher!.section_locks ?? '{}')) as Record<string, string>;

beforeEach(() => {
  vi.clearAllMocks();
  m.draftIds = [7];
  m.calls = [];
  m.events = [];
  m.schema.mockResolvedValue(true);
  m.voucher = voucher();
  m.conds = [cond('open'), cond('close')];
  m.walkaround = [];
});

const ANGLES = ['FRONT', 'REAR', 'LEFT', 'RIGHT', 'DASHBOARD', 'FUEL_GAUGE', 'INTERIOR', 'BOOT'];

describe('addSignature — walk-around set required on a check-in (damage billing)', () => {
  beforeEach(() => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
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

  it('no walk-around photo on the check-in leg = every angle missing', async () => {
    await expect(addSignature(7, SIG('close-hirer'), ACTOR)).rejects.toMatchObject({ missing: ANGLES });
  });

  it('the stage gate runs first: a leg with blank answers is STAGE_INCOMPLETE, not WALKAROUND_INCOMPLETE', async () => {
    m.voucher = voucher({ form_data: JSON.stringify({ ...ANSWERS, 'close.time': '' }) });
    await expect(addSignature(7, SIG('close-hirer'), ACTOR)).rejects.toBeInstanceOf(StageIncompleteError);
    expect(m.calls.some((c) => c.sql.includes('WALKAROUND'))).toBe(false);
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
    await updateVoucherFormDataGuarded(7, { 'open.cleanliness': 'Yes', 'close.cleanliness': 'No' });
    expect(m.conds.map((c) => [c.section_key, c.cleanliness])).toEqual([['open', 'CLEAN'], ['close', 'DIRTY']]);
    const writes = m.calls.filter((c) => c.sql.includes('SET cleanliness'));
    expect(writes.every((c) => c.tx)).toBe(true);
    expect(writes[0].sql).toContain('locked_at IS NULL');
  });

  it('flag on: a locked (signed) leg keeps its cleanliness', async () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    m.conds[0].locked_at = 'then';
    await updateVoucherFormDataGuarded(7, { 'open.cleanliness': 'No' });
    expect(m.conds[0].cleanliness).toBeUndefined();
  });

  it('flag off: no condition write', async () => {
    await updateVoucherFormDataGuarded(7, { 'open.cleanliness': 'No' });
    expect(m.calls.some((c) => c.sql.includes('SET cleanliness'))).toBe(false);
  });
});

describe('updateVoucherFormDataGuarded — server-only keys', () => {
  it('a client PATCH carrying close.closedOn does not persist it', async () => {
    await updateVoucherFormDataGuarded(7, { 'open.cleanliness': 'No', 'close.closedOn': 'VF-000200' });
    expect(String(m.voucher?.form_data)).not.toContain('closedOn');
  });

  it('a stored closedOn (server-written, close locked) survives a client save', async () => {
    m.voucher = voucher({
      form_data: JSON.stringify({ 'close.closedOn': 'VF-000200' }),
      section_locks: JSON.stringify({ close: '2026-12-10T10:00:00' }),
    });
    await updateVoucherFormDataGuarded(7, { 'open.cleanliness': 'No', 'close.closedOn': 'VF-999999' });
    expect(JSON.parse(String(m.voucher?.form_data))['close.closedOn']).toBe('VF-000200');
  });
});

describe('updateVoucherFormDataGuarded — the Open a Close follows is server-kept (M1)', () => {
  const closeLeg = (formData: Record<string, unknown>, extra: R = {}) => voucher({
    voucher_type: 'rental-st-close-passenger', form_data: JSON.stringify(formData), ...extra,
  });
  const stored = () => JSON.parse(String(m.voucher?.form_data)) as Record<string, unknown>;

  it('a PATCH changing details.openVoucherNo keeps the stored link', async () => {
    m.voucher = closeLeg({ 'details.openVoucherNo': 'VF-000123', 'details.hirer': 'Tan' });
    const r = await updateVoucherFormDataGuarded(7, { 'details.openVoucherNo': 'VF-000999', 'details.hirer': 'Lim' });
    expect(r.status).toBe('ok');
    expect(stored()).toMatchObject({ 'details.openVoucherNo': 'VF-000123', 'details.hirer': 'Lim' });
  });

  it('a PATCH erasing it (key left out, or blank) keeps the stored link — the Open cannot be linked again', async () => {
    m.voucher = closeLeg({ 'details.openVoucherNo': 'VF-000123' });
    await updateVoucherFormDataGuarded(7, { 'details.hirer': 'Lim' });
    expect(stored()['details.openVoucherNo']).toBe('VF-000123');
    await updateVoucherFormDataGuarded(7, { 'details.hirer': 'Lim', 'details.openVoucherNo': '' });
    expect(stored()['details.openVoucherNo']).toBe('VF-000123');
  });

  it('a strict save carrying a changed link is not refused for it once details are locked', async () => {
    m.voucher = closeLeg({ 'details.openVoucherNo': 'VF-000123', 'details.hirer': 'Tan' }, { section_locks: JSON.stringify({ details: 'x' }) });
    const r = await updateVoucherFormDataGuarded(7, { 'details.hirer': 'Tan', 'details.openVoucherNo': 'VF-000999' }, 'strict');
    expect(r.status).toBe('ok');
    expect(stored()['details.openVoucherNo']).toBe('VF-000123');
  });

  it('a Close with no stored link never takes one from a client', async () => {
    m.voucher = closeLeg({ 'details.hirer': 'Tan' });
    await updateVoucherFormDataGuarded(7, { 'details.hirer': 'Tan', 'details.openVoucherNo': 'VF-000999' });
    expect(stored()).not.toHaveProperty(['details.openVoucherNo']);
  });

  it('other forms are untouched (an Open leg keeps what the client sends)', async () => {
    m.voucher = voucher({ voucher_type: 'rental-st-open-passenger', form_data: '{}' });
    await updateVoucherFormDataGuarded(7, { 'details.hirer': 'Tan' });
    expect(stored()).toEqual({ 'details.hirer': 'Tan' });
  });
});

describe('addSignature — per-leg lock', () => {
  it('locks the rental Open leg when its required hirer slot is signed (fixes the editable baseline)', async () => {
    const form = await addSignature(7, SIG('open-hirer'), ACTOR);
    expect(form?.sectionLocks).toEqual({ open: expect.any(String), details: expect.any(String) });
    expect(Object.keys(locks()).sort()).toEqual(['details', 'open']);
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
    expect(m.events).toEqual(['begin', 'carry-lookup:open', 'commit', 'condition-audit', 'audit', 'audit']);
    expect(m.conditionAudit).toHaveBeenCalledWith('CONDITION_LOCK', ACTOR, { conditionId: 'cond-open', voucherId: 7, sectionKey: 'open' });
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ fieldName: 'VOUCHER_SECTION_LOCKED', recordId: '7', userEmail: 'mobile:mu-1' }));
    // the slot-less details lock with the first stage and get their own section-lock row, but no condition lock
    expect(m.audit.mock.calls.map((c) => (c[0] as { summary: string }).summary).sort())
      .toEqual(['VOUCHER_SECTION_LOCKED voucher 7 section details', 'VOUCHER_SECTION_LOCKED voucher 7 section open']);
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

  it('two legs locking in one sign lock their condition rows one at a time, in leg order, and audit both', async () => {
    // close-hirer already on the voucher (its leg not yet locked); signing open-hirer completes both legs.
    m.voucher = voucher({ signatures: JSON.stringify([SIG('close-hirer')]) });
    await addSignature(7, SIG('open-hirer'), ACTOR);
    expect(Object.keys(locks()).sort()).toEqual(['close', 'details', 'open']);
    const lockOrder = m.calls.filter((c) => c.sql.includes('IF OBJECT_ID')).map((c) => c.inputs.section_key);
    expect(lockOrder).toEqual(['open', 'close']);
    expect(m.conds.map((c) => c.locked_at)).toEqual(['now', 'now']);
    expect(m.conditionAudit.mock.calls.map((c) => (c[2] as { sectionKey: string; conditionId: string })))
      .toEqual([
        { conditionId: 'cond-open', voucherId: 7, sectionKey: 'open' },
        { conditionId: 'cond-close', voucherId: 7, sectionKey: 'close' },
      ]);
  });

  it('a stage without a condition spec locks with no condition row and no CONDITION_LOCK audit', async () => {
    m.voucher = voucher({ voucher_type: 'inline-optional' });
    m.conds = [];
    await addSignature(7, SIG('open-hirer'), null);
    expect(Object.keys(locks()).sort()).toEqual(['details', 'open']);
    expect(m.conditionAudit).not.toHaveBeenCalled();
    expect(m.audit).toHaveBeenCalledTimes(2);
  });

  it('existing locks are preserved on later legs', async () => {
    m.voucher = voucher({ signatures: JSON.stringify([SIG('open-hirer')]), section_locks: JSON.stringify({ open: '2026-10-20T00:00:00.000Z' }) });
    await addSignature(7, SIG('close-hirer'));
    expect(locks()).toEqual({ open: '2026-10-20T00:00:00.000Z', close: expect.any(String), details: expect.any(String) });
  });

  it('an optional slot alone does not lock; existing locks are preserved on later legs', async () => {
    m.voucher = voucher({ voucher_type: 'inline-optional' });
    await addSignature(7, SIG('open-ccr'));
    expect(locks()).toEqual({});
    m.voucher = voucher({
      voucher_type: 'inline-optional', signatures: JSON.stringify([SIG('open-hirer')]),
      section_locks: JSON.stringify({ open: '2026-10-20T00:00:00.000Z', details: '2026-10-20T00:00:00.000Z' }),
    });
    await addSignature(7, SIG('close-hirer'));
    expect(locks()).toEqual({ open: '2026-10-20T00:00:00.000Z', details: '2026-10-20T00:00:00.000Z', close: expect.any(String) });
  });

  it('allows the first signature of an optional slot in a locked leg', async () => {
    m.voucher = voucher({
      voucher_type: 'inline-optional', signatures: JSON.stringify([SIG('open-hirer')]),
      section_locks: JSON.stringify({ open: 'x', details: 'x' }),
    });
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
    expect(m.audit).toHaveBeenCalledTimes(2);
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

  it('exchange: a stage locks when its customer signs', async () => {
    m.voucher = voucher({ voucher_type: 'exchange-commercial', form_data: JSON.stringify(answersFor('exchange-commercial')) });
    m.conds = [cond('repl-out')];
    const form = await addSignature(7, SIG('repl-out-customer'));
    expect(Object.keys(form?.sectionLocks ?? {}).sort()).toEqual(['details', 'repl-out']);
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
    await updateVoucherFormDataGuarded(7, { ...answersOf('close'), 'close.exteriorRemarks': '1' });
    m.schema.mockResolvedValue(false);
    await addSignature(7, SIG('close-hirer'));
    await updateVoucherFormDataGuarded(7, { 'close.exteriorRemarks': '2' });
    const writes = m.calls.filter((c) => c.sql.includes('UPDATE fc_vehicle_voucher_forms'));
    expect(writes).toHaveLength(4);
    for (const w of writes) {
      expect(w.sql).toMatch(/DECLARE @out TABLE[\s\S]*OUTPUT INSERTED\.id INTO @out[\s\S]*SELECT v\.\*, [^;]*job_replacement_decision FROM fc_vehicle_voucher_forms v INNER JOIN @out/);
      expect(w.sql).not.toMatch(/OUTPUT INSERTED\.\*|OUTPUT INSERTED\.[a-z_]+,/);
    }
  });
});

describe('updateVoucherFormDataGuarded', () => {
  const lockedOpen = () => voucher({ section_locks: JSON.stringify({ open: 'x' }) });

  it('strict: rejects a changed key (incl. .detail) of a locked leg', async () => {
    m.voucher = lockedOpen();
    expect(await updateVoucherFormDataGuarded(7, { 'open.staff': 'Lim' }, 'strict')).toEqual({ status: 'section-locked', sections: ['open'] });
    expect(await updateVoucherFormDataGuarded(7, { 'open.carJackTools.detail': 'gone' }, 'strict')).toEqual({ status: 'section-locked', sections: ['open'] });
    expect(m.calls.some((c) => c.sql.includes('UPDATE'))).toBe(false);
  });

  it('accepts a full-form payload with unchanged locked keys, and keeps locked keys the payload omits', async () => {
    m.voucher = lockedOpen();
    const full = await updateVoucherFormDataGuarded(7, { 'open.staff': 'Tan', 'open.remoteKeySet': 'Qty 2', 'close.exteriorRemarks': '1500' });
    expect(full.status).toBe('ok');
    const stripped = await updateVoucherFormDataGuarded(7, { 'close.exteriorRemarks': '1600' });
    expect(stripped.status === 'ok' && stripped.form.formData).toEqual({ ...answersOf('open'), 'close.exteriorRemarks': '1600', 'open.staff': 'Tan', 'open.remoteKeySet': 'Qty 2' });
    expect(m.calls[0].sql).toMatch(/WITH \(UPDLOCK, HOLDLOCK\)/);
  });

  it('race (strict): sign locks the leg, then a stale PATCH that still edits it → section-locked', async () => {
    await addSignature(7, SIG('open-hirer'));
    const stale = { 'open.staff': 'Tan', 'open.remoteKeySet': 'Qty 1', 'close.exteriorRemarks': null };
    expect(await updateVoucherFormDataGuarded(7, stale, 'strict')).toEqual({ status: 'section-locked', sections: ['open'] });
    expect(JSON.parse(String(m.voucher!.form_data))['open.remoteKeySet']).toBe('Qty 2');
  });

  it('replay after sign (autosave, the default): locked changes dropped, unlocked edits saved, legs reported', async () => {
    await addSignature(7, SIG('open-hirer'));
    const queued = { 'open.staff': 'Lim', 'open.remoteKeySet': 'Qty 1', 'close.exteriorRemarks': '1500' };
    const r = await updateVoucherFormDataGuarded(7, queued);
    expect(r).toMatchObject({ status: 'ok', droppedSections: ['open'] });
    expect(JSON.parse(String(m.voucher!.form_data))).toEqual({
      ...answersOf('details'), ...answersOf('open'), 'open.staff': 'Tan', 'open.remoteKeySet': 'Qty 2', 'close.exteriorRemarks': '1500',
    });
  });

  it('autosave with nothing locked changed → droppedSections empty', async () => {
    m.voucher = lockedOpen();
    expect(await updateVoucherFormDataGuarded(7, { 'close.exteriorRemarks': '1' }, 'autosave')).toMatchObject({ status: 'ok', droppedSections: [] });
  });

  it('not-draft when the voucher left DRAFT', async () => {
    m.voucher = voucher({ status: 'SIGNED' });
    expect(await updateVoucherFormDataGuarded(7, {})).toEqual({ status: 'not-draft' });
  });

  it('protects Breakdown agreements even without the condition schema', async () => {
    m.schema.mockResolvedValue(false);
    const key = 'vehicle.agreementNo';
    m.voucher = voucher({ voucher_type: 'service-breakdown', job_id: 'j', form_data: '{}' });
    await updateVoucherFormDataGuarded(7, { [key]: '' });
    expect(JSON.parse(String(m.voucher.form_data))[key]).toBe('N');
    m.voucher = { ...m.voucher, signatures: JSON.stringify([SIG('breakdown-staff')]) };
    await updateVoucherFormDataGuarded(7, { [key]: 'CHANGED' });
    expect(JSON.parse(String(m.voucher.form_data))[key]).toBe('N');
    expect(m.calls.some(c => c.sql.includes('fc_vehicle_conditions'))).toBe(false);
  });
});

describe('details lock with the first signed stage', () => {
  const signedOpen = () => voucher({
    voucher_type: 'rental-st-passenger',
    form_data: JSON.stringify({ 'details.hirer': 'Tan', 'close.date': null }),
    signatures: JSON.stringify([SIG('open-hirer')]),
    section_locks: JSON.stringify({ open: 'x', details: 'x' }),
  });

  it('rental: changing details.hirer after open is signed is refused', async () => {
    m.voucher = signedOpen();
    expect(await updateVoucherFormDataGuarded(7, { 'details.hirer': 'Lim' }, 'strict')).toEqual({ status: 'section-locked', sections: ['details'] });
  });

  it('rental: the same PATCH with details.hirer unchanged and close.date set succeeds and keeps details', async () => {
    m.voucher = signedOpen();
    const r = await updateVoucherFormDataGuarded(7, { 'details.hirer': 'Tan', 'close.date': '2026-11-20' }, 'strict');
    expect(r.status).toBe('ok');
    expect(JSON.parse(String(m.voucher!.form_data))).toEqual({ 'details.hirer': 'Tan', 'close.date': '2026-11-20' });
  });

  it('exchange: with only repl-out signed, cust-in is editable and repl-out is refused', async () => {
    m.voucher = voucher({
      voucher_type: 'exchange-passenger', form_data: '{}',
      signatures: JSON.stringify([SIG('repl-out-customer')]),
      section_locks: JSON.stringify({ 'repl-out': 'x', details: 'x' }),
    });
    expect((await updateVoucherFormDataGuarded(7, { 'cust-in.items': 'ok' }, 'strict')).status).toBe('ok');
    expect(await updateVoucherFormDataGuarded(7, { 'repl-out.items': 'no' }, 'strict')).toEqual({ status: 'section-locked', sections: ['repl-out'] });
  });

  it('signing the first stage writes the details lock too', async () => {
    m.voucher = voucher({ voucher_type: 'rental-st-passenger', form_data: JSON.stringify(answersFor('rental-st-passenger')) });
    await addSignature(7, SIG('open-hirer'));
    expect(Object.keys(locks()).sort()).toEqual(['details', 'open']);
  });
});

describe('addSignature — stage gate inside the sign transaction', () => {
  const withData = (data: Record<string, unknown>, extra: R = {}) => { m.voucher = voucher({ form_data: JSON.stringify(data), ...extra }); };
  const refusal = (slot: string, actor: typeof ACTOR | null = ACTOR) => addSignature(7, SIG(slot), actor).catch((e: unknown) => e);
  const nothingWritten = () => {
    expect(m.events).toEqual(['begin', 'rollback']);
    expect(m.calls.some((c) => c.sql.includes('UPDATE fc_vehicle_voucher_forms') || c.sql.includes('IF OBJECT_ID'))).toBe(false);
    expect(JSON.parse(String(m.voucher!.signatures))).toEqual([]);
  };

  it('blank required details refuse the first sign, named before the stage; nothing is stored', async () => {
    withData({ ...ANSWERS, 'details.hirer': '', 'details.vehicleRegNo': '  ', 'open.time': '' });
    const e = await refusal('open-hirer');
    expect(e).toBeInstanceOf(StageIncompleteError);
    expect(e).toMatchObject({ sectionKey: 'details', message: '2 answers still needed in Details: Hirer, Vehicle reg no.' });
    nothingWritten();
  });

  it('a blank answer in the stage itself is refused with the stage gate text', async () => {
    withData({ ...ANSWERS, 'close.time': null });
    expect(await refusal('close-hirer')).toMatchObject({ sectionKey: 'close', message: '1 answer still needed in Close rental: Time in' });
    nothingWritten();
  });

  it('reads the answers from the row it locks (UPDLOCK), on the transaction — a PATCH that blanked one first is seen', async () => {
    withData({ ...ANSWERS, 'open.staff': '' });
    expect(await refusal('open-hirer')).toBeInstanceOf(StageIncompleteError);
    expect(m.calls[0].sql).toMatch(/WITH \(UPDLOCK, HOLDLOCK\)/);
    expect(m.calls.every((c) => c.tx)).toBe(true);
  });

  it('no condition row for a stage that captures condition → readings still needed', async () => {
    m.conds = [cond('close')];
    const e = await refusal('open-hirer');
    expect(e).toMatchObject({ sectionKey: 'open', message: 'Readings still needed in Open rental: odometer and fuel or EV level.' });
    nothingWritten();
  });

  it('a condition row without an odometer, or without fuel and EV, is not enough', async () => {
    m.conds = [cond('open', { odometer_km: null })];
    expect(await refusal('open-hirer')).toBeInstanceOf(StageIncompleteError);
    m.events = [];
    m.conds = [cond('open', { fuel_eighths: null, battery_pct: null })];
    expect(await refusal('open-hirer')).toMatchObject({ message: 'Readings still needed in Open rental: odometer and fuel or EV level.' });
  });

  it('an empty tank (0 eighths) or an EV battery % counts as a reading', async () => {
    m.conds = [cond('open', { fuel_eighths: 0 })];
    expect(await addSignature(7, SIG('open-hirer'), ACTOR)).not.toBeNull();
    m.voucher = voucher();
    m.conds = [cond('open', { fuel_eighths: null, battery_pct: 64 })];
    expect(await addSignature(7, SIG('open-hirer'), ACTOR)).not.toBeNull();
  });

  it('exchange: the message names the stage by its group', async () => {
    m.voucher = voucher({ voucher_type: 'exchange-passenger', form_data: JSON.stringify(answersFor('exchange-passenger')) });
    m.conds = [];
    expect(await refusal('repl-in-customer')).toMatchObject({
      sectionKey: 'repl-in', message: 'Readings still needed in Form 2 · Replacement vehicle · Check-in: odometer and fuel or EV level.',
    });
  });

  it('details already locked by an earlier sign are not re-checked (they can no longer change)', async () => {
    withData({ ...ANSWERS, 'details.hirer': '' }, {
      signatures: JSON.stringify([SIG('open-hirer')]), section_locks: JSON.stringify({ open: 'x', details: 'x' }),
    });
    expect(await addSignature(7, SIG('close-hirer'), ACTOR)).not.toBeNull();
  });

  it('a replay of a sign that already landed takes the idempotent path, never re-gated', async () => {
    const input = { ...SIG('open-hirer'), clientSignatureId: '55555555-5555-4555-8555-555555555555' };
    withData({}, { signatures: JSON.stringify([input]), section_locks: JSON.stringify({ open: 'x', details: 'x' }) });
    m.conds = [];
    expect((await addSignature(7, input, ACTOR))?.signatures).toHaveLength(1);
    expect(m.calls.some((c) => c.sql.includes('odometer_km'))).toBe(false);
  });

  it('without the condition schema: the answers are still gated (no readings can exist there)', async () => {
    m.schema.mockResolvedValue(false);
    withData({ ...ANSWERS, 'details.makeModel': '' });
    expect(await refusal('open-hirer')).toMatchObject({ sectionKey: 'details', message: '1 answer still needed in Details: Make / model' });
    expect(m.calls.some((c) => c.sql.includes('UPDATE'))).toBe(false);
    m.conds = [];
    withData(ANSWERS);
    expect(await addSignature(7, SIG('open-hirer'), ACTOR)).not.toBeNull();
  });
});

describe('office agreement on the job car', () => {
  const key = 'details.agreementNo';
  const exchange = (value: string, extra: R = {}) => voucher({
    job_id: 'j', voucher_type: 'exchange-passenger', form_data: JSON.stringify({ [key]: value, other: 'kept' }), ...extra,
  });
  const stored = () => JSON.parse(String(m.voucher!.form_data));
  beforeEach(() => { m.agreement = 'N'; });

  it('starts independent transactions together and isolates a failed voucher', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      m.draftIds = [8, 7];
      m.voucher = exchange('OLD');
      await propagateAgreementToDraftVouchers('j', 'OLD', 'N');
      expect(stored()[key]).toBe('N');
      expect(log).toHaveBeenCalledWith('[agreement] draft voucher update failed:', 8, 'lock failed');
      expect(m.events.slice(0, 2)).toEqual(['begin', 'begin']);
    } finally { log.mockRestore(); }
  });

  it.each(['', 'OLD'])('propagates over "%s" once under the voucher lock and supports clearing', async value => {
    m.voucher = exchange(value);
    await propagateAgreementToDraftVouchers('j', 'OLD', 'N');
    expect(stored()).toEqual({ [key]: 'N', other: 'kept' });
    expect(m.calls[0].inputs).toEqual({ jobId: 'j' });
    expect(m.calls[1].sql).toContain('UPDLOCK, HOLDLOCK');
    expect(m.calls[1].tx).toBeTruthy();
    expect(m.calls[3].tx).toBe(m.calls[1].tx);
    await propagateAgreementToDraftVouchers('j', 'OLD', 'N');
    expect(m.calls.filter(c => c.sql.includes('UPDATE fc_vehicle_voucher_forms'))).toHaveLength(1);
    m.agreement = null;
    await propagateAgreementToDraftVouchers('j', 'N', null);
    expect(stored()[key]).toBe('');
  });

  it.each([
    { status: 'SIGNED' }, { status: 'VOID' }, { signatures: JSON.stringify([SIG('cust-in-customer')]) },
    { section_locks: JSON.stringify({ details: 'now' }) }, { vehicle_number: 'OTHER' },
    { job_id: 'another-job' }, { voucher_type: 'pre-open-check' },
    { signatures: '[{"slotKey":"cust-in-customer"}]' },
    { form_data: JSON.stringify({ [key]: 'CCR' }) },
  ])('rechecks eligibility after locking %o', async extra => {
    m.voucher = exchange('OLD', extra);
    await propagateAgreementToDraftVouchers('j', 'OLD', 'N');
    expect(m.calls.some(c => c.sql.includes('UPDATE fc_vehicle_voucher_forms'))).toBe(false);
  });

  it.each([
    ['rental-st-passenger', 'details', 'open-hirer'],
    ['rental-lt-close-commercial', 'details', 'close-hirer'],
    ['service-breakdown', 'vehicle', 'breakdown-staff'],
  ])('%s propagates and restores blanks only until the first signature or section lock', async (type, section, slot) => {
    const field = `${section}.agreementNo`;
    const draft = (extra: R = {}) => voucher({
      job_id: 'j', voucher_type: type, form_data: JSON.stringify({ [field]: 'OLD' }), ...extra,
    });
    m.voucher = draft();
    await propagateAgreementToDraftVouchers('j', 'OLD', 'N');
    expect(stored()[field]).toBe('N');
    await updateVoucherFormDataGuarded(7, { [field]: '' });
    expect(stored()[field]).toBe('N');
    for (const guard of [
      { signatures: JSON.stringify([SIG(slot)]) },
      { signatures: JSON.stringify([{ slotKey: slot }]) },
      { section_locks: JSON.stringify({ [section]: 'now' }) },
    ]) {
      m.voucher = draft(guard);
      await propagateAgreementToDraftVouchers('j', 'OLD', 'N');
      expect(stored()[field]).toBe('OLD');
      await updateVoucherFormDataGuarded(7, { [field]: '', other: 'edited' });
      expect(stored()).toMatchObject({ [field]: 'OLD', other: 'edited' });
    }
    m.voucher = draft({ vehicle_number: 'OTHER' });
    await propagateAgreementToDraftVouchers('j', 'OLD', 'N');
    expect(stored()[field]).toBe('OLD');
    await updateVoucherFormDataGuarded(7, { [field]: '' });
    expect(stored()[field]).toBe('');
  });

  it('restores a stale blank during autosave, respecting typed numbers, car, signature and schema', async () => {
    async function save(extra: R, value = '') {
      m.voucher = exchange('', extra);
      await updateVoucherFormDataGuarded(7, { [key]: value });
      return stored()[key];
    }
    expect(await save({})).toBe('N');
    expect(m.calls.find(c => c.sql.includes('SELECT vehicle_number, agreement_no'))?.tx).toBe(m.calls[0].tx);
    expect(await save({}, 'CCR')).toBe('CCR');
    expect(await save({ vehicle_number: 'OTHER' })).toBe('');
    expect(await save({ signatures: JSON.stringify([SIG('cust-in-customer')]) })).toBe('');
    expect(await save({ section_locks: JSON.stringify({ details: 'now' }) })).toBe('');
    m.ready.mockResolvedValueOnce(false);
    expect(await save({})).toBe('');
  });
});
