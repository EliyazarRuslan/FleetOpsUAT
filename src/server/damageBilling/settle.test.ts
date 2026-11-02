import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
const m = vi.hoisted(() => ({
  audit: vi.fn(async () => {}), view: vi.fn(), store: vi.fn(), read: vi.fn(), mail: vi.fn(),
}));
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit, logPatchAudit: vi.fn(), logRowDiffAudit: vi.fn() }));
vi.mock('@/server/appSettings', () => ({ getNumberSetting: vi.fn(async () => 0.09) }));
vi.mock('./assessments', async (importOriginal) => ({ ...(await importOriginal<typeof import('./assessments')>()), getAssessment: m.view }));
vi.mock('./settlementPdf', () => ({ renderAndStoreSettlement: m.store, readSettlementPdf: m.read }));
vi.mock('./settleEmail', () => ({ sendSettlementEmail: m.mail }));

import { EMPTY_OPTIONS } from '@/lib/damageBilling/adjustments';
import { callsMatching, db, dbModule, onSql, resetDb, sqlError } from './__fixtures__/fakeDb';
import { ASSESSMENT_ID } from './__fixtures__/scenario';
import { DamageBillingError } from './errors';
import { resetDamageBillingSchemaCache } from './schema';
import { recordOutcome, sendSettlement, signAssessment } from './settle';

const P = (await dbModule.getPool()) as never;
const actor = { userId: 7, email: 'cce@gb.com', fullName: 'Siti Rahman' };
const RV = '0x00000000000007D1';
const PDF_URL = `/uploads/damage-settlements/${ASSESSMENT_ID}/0f8fad5b-d9cb-469f-a165-70867728950e.pdf`;
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof DamageBillingError ? e.code : String(e)));

let header: Record<string, unknown>;
let charge: Record<string, unknown> | null;
const headerRow = (over: Record<string, unknown> = {}) => ({
  id: ASSESSMENT_ID, ref: 'DMG-2026-00007', condition_id: 'c', voucher_id: 42, vehicle_number: 'SGX1234A',
  agreement_no: 'AG-1', customer_code: 'C001', customer_name: 'Acme Pte Ltd', price_table: 'ASIAN',
  mileage_allowance_km: null, status: 'READY', subtotal: '200.00', gst_rate: '0.0900', gst_amount: '18.00',
  total: '218.00', needs_manager: 0, row_version: RV, options: JSON.stringify(EMPTY_OPTIONS),
  signed_by_user_id: 7, signed_at: new Date(0), pdf_url: PDF_URL, sent_to: null, sent_at: null, charge_id: null,
  outcome_note: null, confirmed_status: null, workshop_job_id: null, ...over,
});
const line = { kind: 'DENT', label: 'Dent repair (1 panel)', markIds: ['m1'], panelIds: ['front-door-l'], amount: 200, quantity: 1, unitRate: 200, engineAmount: 200, adjustReason: null, raised: false, sort: 0, id: 'l1' };
const view = (over: Record<string, unknown> = {}) => ({
  id: ASSESSMENT_ID, ref: 'DMG-2026-00007', status: 'READY', rowVersion: RV, vehicleNumber: 'SGX1234A', agreementNo: 'AG-1',
  customerName: 'Acme Pte Ltd', customerCode: 'C001', subtotal: 200, gstRate: 0.09, gstAmount: 18, total: 218, canSign: true,
  suggestedStatus: 'Pending Repair', lines: [line],
  recomputed: { lines: [{ ...line, approved: false, manual: false, lineKey: 'DENT' }], outOfDate: false, coarseMarkIds: [] },
  inputs: { vehicle: { model: 'Corolla' }, checkOutAt: null, capturedAt: null, diagramType: 'CAR', readings: { out: null, in: {} }, marks: [], photos: [] },
  ...over,
});
const SEND = { rowVersion: RV, to: ['ops@acme.sg'], cc: ['fin@acme.sg'], message: 'Hi' };

beforeEach(() => {
  resetDb();
  resetDamageBillingSchemaCache();
  vi.clearAllMocks();
  header = headerRow();
  charge = null;
  onSql(/FROM fc_damage_assessments a/, () => [header]);
  onSql(/FROM fc_damage_assessment_lines WHERE assessment_id/, [{ id: 'l1', kind: 'DENT', label: 'Dent', mark_ids: '[]', panel_ids: '[]', quantity: 1, amount: 200, raised: 0, sort: 0 }]);
  onSql(/SELECT COUNT\(\*\) AS cnt FROM fc_customer_charges/, [{ cnt: 3 }]);
  onSql(/FROM vehicles WHERE/, [{ id: 'veh-1' }]);
  onSql(/FROM fc_customer_charges WITH \(UPDLOCK/, () => (charge ? [charge] : []));
  m.view.mockResolvedValue(view());
  m.store.mockResolvedValue(PDF_URL);
  m.read.mockResolvedValue(Buffer.from('%PDF'));
  m.mail.mockResolvedValue({ messageId: 'x', accepted: ['ops@acme.sg'], rejected: [] });
});

describe('signAssessment', () => {
  it('renders from the stored lines, stamps signer + pdf in a transaction, audits', async () => {
    await signAssessment(P, ASSESSMENT_ID, RV, actor);
    expect(m.store).toHaveBeenCalledWith(ASSESSMENT_ID, expect.objectContaining({ signerName: 'Siti Rahman', lines: [line], total: 218 }));
    const upd = callsMatching(/SET signed_by_user_id = @user_id/)[0];
    expect(upd.tx).toBe(true);
    expect(upd.inputs).toMatchObject({ user_id: 7, pdf_url: PDF_URL, suggested: 'Pending Repair' });
    expect(m.audit).toHaveBeenCalledWith(actor, expect.objectContaining({ summary: expect.stringContaining('Signed settlement DMG-2026-00007') }));
  });

  it.each([
    ['stale version', () => { header = headerRow({ row_version: '0x00000000000007D2' }); }, 'CONFLICT'],
    ['not READY', () => { m.view.mockResolvedValue(view({ status: 'DRAFT' })); }, 'BAD_STATUS'],
    ['cannot sign', () => { m.view.mockResolvedValue(view({ canSign: false })); }, 'PRICE_NEEDED'],
    ['price needed', () => { m.view.mockResolvedValue(view({ lines: [{ ...line, amount: null }] })); }, 'PRICE_NEEDED'],
    ['rate card changed', () => { m.view.mockResolvedValue(view({ recomputed: { ...view().recomputed, outOfDate: true } })); }, 'BAD_STATUS'],
  ])('%s → %s, nothing stored', async (_n, arrange, expected) => {
    arrange();
    expect(await code(signAssessment(P, ASSESSMENT_ID, RV, actor))).toBe(expected);
    expect(m.store).not.toHaveBeenCalled();
    expect(callsMatching(/SET signed_by_user_id/)).toHaveLength(0);
  });
});

describe('sendSettlement', () => {
  it('emails the stored PDF, then SENT + one DRAFT DAMAGE charge in one transaction', async () => {
    await sendSettlement(P, ASSESSMENT_ID, SEND, actor);
    expect(m.mail).toHaveBeenCalledWith({ ref: 'DMG-2026-00007', vehicleNumber: 'SGX1234A', total: 218 }, Buffer.from('%PDF'), SEND, actor);
    const ins = callsMatching(/INSERT INTO fc_customer_charges/)[0];
    expect(ins.tx).toBe(true);
    expect(ins.inputs).toMatchObject({
      source_type: 'DAMAGE', customer_code: 'C001', customer_name: 'Acme Pte Ltd', amount: 200, tax_amount: 18,
      description: 'DMG-2026-00007 damage settlement — SGX1234A', vehicle_id: 'veh-1', created_by: 7,
    });
    const upd = callsMatching(/SET status = 'SENT'/)[0];
    expect(upd.tx).toBe(true);
    expect(upd.inputs).toMatchObject({ sent_to: 'ops@acme.sg, fin@acme.sg', charge_id: ins.inputs.id });
    expect(db.commits).toBe(2); // the send claim, then SENT + charge
    expect(m.audit).toHaveBeenCalledWith(actor, expect.objectContaining({ module: 'customer-charges', action: 'CREATE' }));
  });

  it('email failure changes nothing (no charge, no status)', async () => {
    m.mail.mockRejectedValue(new Error('SMTP down'));
    await expect(sendSettlement(P, ASSESSMENT_ID, SEND, actor)).rejects.toThrow('SMTP down');
    expect(callsMatching(/INSERT INTO fc_customer_charges/)).toHaveLength(0);
    expect(callsMatching(/SET status = 'SENT'/)).toHaveLength(0);
  });

  it.each([
    ['not signed', { signed_at: null, pdf_url: null }, 'NOT_SIGNED'],
    ['no customer', { customer_code: null }, 'NO_CUSTOMER'],
    ['already sent', { status: 'SENT' }, 'BAD_STATUS'],
    ['stale', { row_version: '0x00000000000007D2' }, 'CONFLICT'],
  ])('%s → %s before any email', async (_n, over, expected) => {
    header = headerRow(over);
    expect(await code(sendSettlement(P, ASSESSMENT_ID, SEND, actor))).toBe(expected);
    expect(m.mail).not.toHaveBeenCalled();
  });

  it('missing PDF file → PDF_MISSING, no email', async () => {
    m.read.mockResolvedValue(null);
    expect(await code(sendSettlement(P, ASSESSMENT_ID, SEND, actor))).toBe('PDF_MISSING');
    expect(m.mail).not.toHaveBeenCalled();
  });

  it('commit fails after the email → SEND_NOT_RECORDED, logged loudly', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    onSql(/SET status = 'SENT'/, new Error('connection reset'));
    expect(await code(sendSettlement(P, ASSESSMENT_ID, SEND, actor))).toBe('SEND_NOT_RECORDED');
    expect(db.rollbacks).toBe(1);
    expect(String(err.mock.calls[0][0])).toContain('WAS EMAILED BUT NOT RECORDED');
    err.mockRestore();
  });

  it('retry after a lost commit never duplicates the charge (guarded on charge_id)', async () => {
    let reads = 0;
    // Pre-check sees READY; inside the transaction the earlier attempt already landed.
    onSql(/FROM fc_damage_assessments a/, () => [++reads === 1 ? header : headerRow({ status: 'SENT', charge_id: 'c-1' })]);
    await sendSettlement(P, ASSESSMENT_ID, SEND, actor);
    expect(callsMatching(/INSERT INTO fc_customer_charges/)).toHaveLength(0);
    expect(callsMatching(/SET status = 'SENT'/)).toHaveLength(0);
  });

  it('a charge already linked while READY is reused, not re-created', async () => {
    header = headerRow({ charge_id: 'c-1' });
    await sendSettlement(P, ASSESSMENT_ID, SEND, actor);
    expect(callsMatching(/INSERT INTO fc_customer_charges/)).toHaveLength(0);
    expect(callsMatching(/SET status = 'SENT'/)[0].inputs.charge_id).toBe('c-1');
  });

  it('a charge_ref race (unique violation) retries the whole transaction', async () => {
    let n = 0;
    onSql(/INSERT INTO fc_customer_charges/, () => (++n === 1 ? sqlError(2627) : []));
    await sendSettlement(P, ASSESSMENT_ID, SEND, actor);
    expect(n).toBe(2);
    expect(db.rollbacks).toBe(1);
    expect(db.commits).toBe(2); // claim + the retried record
  });
});

describe('recordOutcome', () => {
  beforeEach(() => { header = headerRow({ status: 'SENT', charge_id: 'c-1' }); });

  it('ACCEPTED: status only, charge untouched', async () => {
    await recordOutcome(P, ASSESSMENT_ID, { rowVersion: RV, outcome: 'ACCEPTED', note: '' }, actor);
    expect(callsMatching(/UPDATE fc_damage_assessments SET status = @status/)[0].inputs).toMatchObject({ status: 'ACCEPTED', note: null });
    expect(callsMatching(/UPDATE fc_customer_charges/)).toHaveLength(0);
  });

  it.each(['DRAFT', 'SENT', 'DISPUTED'])('WAIVED waives a %s charge in the same transaction', async (status) => {
    charge = { status, description: 'DMG-2026-00007 damage settlement — SGX1234A', amount: 200, customer_code: 'C001' };
    await recordOutcome(P, ASSESSMENT_ID, { rowVersion: RV, outcome: 'WAIVED', note: 'Goodwill' }, actor);
    const upd = callsMatching(/SET status = 'WAIVED'/)[0];
    expect(upd.tx).toBe(true);
    expect(upd.inputs).toMatchObject({ id: 'c-1', approved_by: 7 });
    expect(String(upd.inputs.description)).toContain('\nWaive: Goodwill (DMG-2026-00007)');
    expect(m.audit).toHaveBeenCalledWith(actor, expect.objectContaining({ module: 'customer-charges', oldValue: status, newValue: 'WAIVED' }));
  });

  it.each([
    ['WAIVED', 'PAID'], ['DISPUTED', 'PAID'], ['DISPUTED', 'WAIVED'], ['WAIVED', 'VOID'],
  ])('#3: %s with a %s charge fails CHARGE_STATE (409) — nothing changes', async (outcome, status) => {
    charge = { status, description: null, amount: 200, customer_code: 'C001' };
    const err = await recordOutcome(P, ASSESSMENT_ID, { rowVersion: RV, outcome: outcome as 'WAIVED', note: 'x' }, actor).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'CHARGE_STATE', status: 409 });
    expect(callsMatching(/UPDATE fc_customer_charges/)).toHaveLength(0);
    expect(callsMatching(/UPDATE fc_damage_assessments SET status = @status/)).toHaveLength(0);
    expect(db.rollbacks).toBe(1);
  });

  it.each(['DRAFT', 'SENT'])('#3: DISPUTED disputes a %s charge (a DRAFT must not stay sendable)', async (status) => {
    charge = { status, description: null, amount: 200, customer_code: 'C001' };
    await recordOutcome(P, ASSESSMENT_ID, { rowVersion: RV, outcome: 'DISPUTED', note: 'Was there before' }, actor);
    expect(callsMatching(/SET status = 'DISPUTED'/)[0].inputs.description).toBe('Dispute: Was there before (DMG-2026-00007)');
    expect(m.audit).toHaveBeenCalledWith(actor, expect.objectContaining({ module: 'customer-charges', oldValue: status, newValue: 'DISPUTED' }));
  });

  it.each([['DISPUTED', 'DISPUTED'], ['WAIVED', 'WAIVED']])('#3: %s with a charge already %s records the outcome, charge untouched', async (outcome, status) => {
    charge = { status, description: null, amount: 200, customer_code: 'C001' };
    await recordOutcome(P, ASSESSMENT_ID, { rowVersion: RV, outcome: outcome as 'WAIVED', note: 'x' }, actor);
    expect(callsMatching(/UPDATE fc_customer_charges/)).toHaveLength(0);
    expect(callsMatching(/UPDATE fc_damage_assessments SET status = @status/)[0].inputs.status).toBe(outcome);
  });

  it.each([
    ['READY', RV, 'BAD_STATUS'], ['ACCEPTED', RV, 'BAD_STATUS'], ['SENT', '0x00000000000007D2', 'CONFLICT'],
  ])('from %s (version %s) → %s, rolled back', async (status, rv, expected) => {
    header = headerRow({ status, charge_id: 'c-1' });
    expect(await code(recordOutcome(P, ASSESSMENT_ID, { rowVersion: rv, outcome: 'ACCEPTED', note: '' }, actor))).toBe(expected);
    expect(db.rollbacks).toBe(1);
  });
});

describe('M5 review fixes — sign / send', () => {
  const mailOrder = () => m.mail.mock.invocationCallOrder[0];

  it('#1: sign and send refuse while a broad mark has no panel (COARSE_MARKS_UNASSIGNED)', async () => {
    m.view.mockResolvedValue(view({ recomputed: { ...view().recomputed, coarseMarkIds: ['m9'] }, canSign: false }));
    expect(await code(signAssessment(P, ASSESSMENT_ID, RV, actor))).toBe('COARSE_MARKS_UNASSIGNED');
    expect(m.store).not.toHaveBeenCalled();
    expect(await code(sendSettlement(P, ASSESSMENT_ID, SEND, actor))).toBe('COARSE_MARKS_UNASSIGNED');
    expect(m.mail).not.toHaveBeenCalled();
  });

  it('#6: claims the send under UPDLOCK before emailing, then stamps mailed_at', async () => {
    const order: string[] = [];
    onSql(/SET send_claimed_at = GETDATE\(\)/, () => { order.push('claim'); return []; });
    onSql(/SET mailed_at = GETDATE\(\)/, () => { order.push('mailed'); return []; });
    m.mail.mockImplementation(async () => { order.push('mail'); return { messageId: 'x', accepted: [], rejected: [] }; });
    await sendSettlement(P, ASSESSMENT_ID, SEND, actor);
    expect(order).toEqual(['claim', 'mail', 'mailed']);
    const claim = callsMatching(/SET send_claimed_at = GETDATE\(\)/)[0];
    expect(claim).toMatchObject({ tx: true, inputs: { id: ASSESSMENT_ID, user_id: 7 } });
    expect(callsMatching(/FROM fc_damage_assessments a WITH \(UPDLOCK, HOLDLOCK\)/).length).toBeGreaterThanOrEqual(1);
    expect(mailOrder()).toBeGreaterThan(0);
  });

  it('#6: a concurrent second send → SEND_IN_PROGRESS, no email', async () => {
    header = headerRow({ send_claimed_at: new Date(), send_claimed_by: 8, send_claim_active: 1, mailed_at: null });
    expect(await code(sendSettlement(P, ASSESSMENT_ID, SEND, actor))).toBe('SEND_IN_PROGRESS');
    expect(m.mail).not.toHaveBeenCalled();
    expect(callsMatching(/INSERT INTO fc_customer_charges/)).toHaveLength(0);
  });

  it('#6: a retry after SEND_NOT_RECORDED does not re-email when the email went — it completes the commit (old rowVersion accepted)', async () => {
    header = headerRow({ row_version: '0x00000000000007D9', send_claimed_at: new Date(), send_claimed_by: 7, send_claim_active: 1, mailed_at: new Date() });
    await sendSettlement(P, ASSESSMENT_ID, SEND, actor);
    expect(m.mail).not.toHaveBeenCalled();
    expect(callsMatching(/SET send_claimed_at = GETDATE\(\)/)).toHaveLength(0);
    expect(callsMatching(/INSERT INTO fc_customer_charges/)).toHaveLength(1);
    expect(callsMatching(/SET status = 'SENT'/)).toHaveLength(1);
  });

  it('#6: a stale claim (10 min, never mailed) is taken over and the email goes', async () => {
    header = headerRow({ send_claimed_at: new Date(0), send_claimed_by: 8, send_claim_active: 0, mailed_at: null });
    await sendSettlement(P, ASSESSMENT_ID, SEND, actor);
    expect(callsMatching(/SET send_claimed_at = GETDATE\(\)/)).toHaveLength(1);
    expect(m.mail).toHaveBeenCalledTimes(1);
  });

  it('#6: an email failure releases the claim (only our own, only if not mailed)', async () => {
    m.mail.mockRejectedValue(new Error('SMTP down'));
    await expect(sendSettlement(P, ASSESSMENT_ID, SEND, actor)).rejects.toThrow('SMTP down');
    const release = callsMatching(/SET send_claimed_at = NULL, send_claimed_by = NULL/)[0];
    expect(release.inputs).toMatchObject({ id: ASSESSMENT_ID, user_id: 7 });
    expect(release.sql).toContain('mailed_at IS NULL');
  });

  it('#6: sign refuses while a send is claimed', async () => {
    header = headerRow({ send_claimed_at: new Date(), send_claimed_by: 8, send_claim_active: 1 });
    expect(await code(signAssessment(P, ASSESSMENT_ID, RV, actor))).toBe('SEND_IN_PROGRESS');
    expect(m.store).not.toHaveBeenCalled();
  });
});

describe('M5 #10: the charge vehicle link normalises the plate on both sides', () => {
  it('matches vehicles.vehicle_number with spaces / case removed', async () => {
    header = headerRow({ vehicle_number: 'sgx 1234a' });
    await sendSettlement(P, ASSESSMENT_ID, SEND, actor);
    const q = callsMatching(/FROM vehicles WHERE/)[0];
    expect(q.sql).toContain("UPPER(REPLACE(vehicle_number, ' ', ''))");
    expect(q.inputs.plate).toBe('SGX1234A');
  });
});
