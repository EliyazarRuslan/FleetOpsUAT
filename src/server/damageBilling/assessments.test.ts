import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
const audit = vi.hoisted(() => ({ action: vi.fn(async () => {}), patch: vi.fn(async () => {}) }));
vi.mock('@/server/audit', () => ({ logActionAudit: audit.action, logPatchAudit: audit.patch, logRowDiffAudit: vi.fn() }));
vi.mock('@/server/appSettings', () => ({
  getNumberSetting: vi.fn(async (key: string) => (key === 'damage_billing.price_needed_manager_threshold' ? 300 : 0.09)),
}));

import { EMPTY_OPTIONS, type AssessmentOptions } from '@/lib/damageBilling/adjustments';
import type { SaveAssessmentInput } from '@/lib/damageBilling/assessmentSchemas';
import { callsMatching, db, dbModule, onSql, resetDb, sqlError } from './__fixtures__/fakeDb';
import { ASSESSMENT_ID, baselineRow, COND_IN, condRow, DB_RATES, markRow, scenario } from './__fixtures__/scenario';
import { approveRaise, getAssessment, markReady, openAssessment, reopenAssessment, saveAssessment, sendBack } from './assessments';
import { DamageBillingError } from './errors';
import { formatAssessmentRef } from './refNo';
import { resetDamageBillingSchemaCache } from './schema';

const actor = { userId: 7, email: 'cce@gb.com' };
const RV = '0x00000000000007D1';
const RV2 = '0x00000000000007D2';
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof DamageBillingError ? e.code : String(e)));
const P = (await dbModule.getPool()) as never;
const pool = async () => P;

const state: { header: Record<string, unknown> | null; lines: Record<string, unknown>[] } = { header: null, lines: [] };

const headerRow = (over: Record<string, unknown> = {}, options: Partial<AssessmentOptions> = {}) => ({
  id: ASSESSMENT_ID, ref: 'DMG-2026-00007', condition_id: COND_IN, voucher_id: 42, vehicle_number: 'SGX1234A',
  agreement_no: 'AG-1', customer_code: 'C001', customer_name: 'Acme Pte Ltd', price_table: 'ASIAN',
  mileage_allowance_km: null, status: 'DRAFT', subtotal: '225.00', gst_rate: '0.0900', gst_amount: '20.25',
  total: '245.25', needs_manager: 0, manager_approved_by: null, manager_approved_at: null, created_by_user_id: 7,
  created_at: new Date(0), updated_at: new Date(0), row_version: RV,
  options: JSON.stringify({ ...EMPTY_OPTIONS, ...options }), ...over,
});

const storedLine = (over: Record<string, unknown> = {}) => ({
  id: 'l1', kind: 'SCRATCH', label: 'Scratch repair (1 panel)', mark_ids: '["m1"]', panel_ids: '["front-door-l"]',
  quantity: '1.00', unit_rate: '225.00', engine_amount: '225.00', amount: '225.00', adjust_reason: null, raised: 0, sort: 0, ...over,
});

/** One NEW scratch on the front door, fuel 8 → 5 (FUEL rate is "price needed"). */
function standardScenario(over: Parameters<typeof scenario>[0] = {}) {
  scenario({ marks: [markRow('m1')], ...over });
  onSql(/FROM fc_damage_assessments a/, () => (state.header ? [state.header] : []));
  onSql(/FROM fc_damage_assessment_lines WHERE assessment_id/, () => state.lines);
  onSql(/SELECT id FROM fc_damage_assessments/, () => (state.header ? [{ id: state.header.id }] : []));
  onSql(/MERGE fc_damage_assessment_counters/, [{ yr: 2026, last_no: 7 }]);
  onSql(/UPDATE fc_damage_assessments\s+SET price_table/, [{ row_version: RV2 }]);
}

/** The stored lines a fresh save of the standard scenario writes (amount overrides by kind). */
const CURRENT_LINES = (amounts: Record<string, number | null> = {}) => [
  storedLine({ amount: String(amounts.SCRATCH ?? 225) }),
  storedLine({ id: 'l2', kind: 'FUEL', label: 'Fuel top-up (3/8 tank)', mark_ids: '[]', panel_ids: '[]', amount: null, engine_amount: null, sort: 1 }),
  storedLine({ id: 'l3', kind: 'FUEL_SURCHARGE', label: 'Refuelling surcharge', mark_ids: '[]', panel_ids: '[]', amount: '25.00', sort: 2 }),
];

const save = (over: Partial<SaveAssessmentInput> = {}) => saveAssessment(P, ASSESSMENT_ID, {
  rowVersion: RV, priceTable: 'ASIAN', mileageAllowanceKm: null, panelBeatingPanelIds: [], panelOverrides: {},
  lineEdits: [], manualLines: [], removedLines: [], stickerPanels: null, ...over,
}, actor);

beforeEach(async () => {
  resetDb();
  resetDamageBillingSchemaCache();
  vi.clearAllMocks();
  state.header = null;
  state.lines = [];
});

describe('refs', () => {
  it('DMG-YYYY-NNNNN', () => {
    expect(formatAssessmentRef(2026, 7)).toBe('DMG-2026-00007');
    expect(formatAssessmentRef(2027, 12345)).toBe('DMG-2027-12345');
  });
});

describe('openAssessment', () => {
  it('creates header, options and engine lines in one transaction with a counter ref', async () => {
    standardScenario();
    onSql(/INSERT INTO fc_damage_assessments\b/, () => { state.header = headerRow(); return []; });
    const out = await openAssessment(await pool(), COND_IN, actor);
    expect(out.created).toBe(true);
    const insert = callsMatching(/INSERT INTO fc_damage_assessments\b/)[0];
    expect(insert.tx).toBe(true);
    expect(insert.inputs).toMatchObject({
      ref: 'DMG-2026-00007', condition_id: COND_IN, voucher_id: 42, price_table: 'ASIAN', status: 'DRAFT',
      subtotal: 250, gst_rate: 0.09, gst_amount: 22.5, total: 272.5, customer_code: 'C001', user_id: 7,
    });
    expect(callsMatching(/MERGE fc_damage_assessment_counters WITH \(UPDLOCK, HOLDLOCK\)/)[0].tx).toBe(true);
    expect(callsMatching(/SELECT id FROM fc_damage_assessments WITH \(UPDLOCK, HOLDLOCK\)/)).toHaveLength(1);
    const lines = callsMatching(/INSERT INTO fc_damage_assessment_lines/)[0];
    expect([lines.inputs.kind0, lines.inputs.kind1, lines.inputs.kind2]).toEqual(['SCRATCH', 'FUEL', 'FUEL_SURCHARGE']);
    expect([lines.inputs.amount0, lines.inputs.amount1, lines.inputs.amount2]).toEqual([225, null, 25]);
    expect(callsMatching(/INSERT INTO fc_damage_assessment_options/)).toHaveLength(1);
    expect(db.commits).toBe(1);
    expect(audit.action).toHaveBeenCalledWith(actor, expect.objectContaining({ action: 'CREATE', recordId: expect.any(String) }));
    expect(out.assessment.recomputed.lines.map((l) => l.lineKey)).toEqual(['SCRATCH', 'FUEL', 'FUEL_SURCHARGE']);
    expect(out.assessment.canSign).toBe(false); // FUEL is "price needed"
  });

  it('is idempotent: an existing assessment is returned, nothing written', async () => {
    standardScenario();
    state.header = headerRow();
    const out = await openAssessment(await pool(), COND_IN, actor);
    expect(out.created).toBe(false);
    expect(callsMatching(/INSERT INTO/)).toHaveLength(0);
    expect(db.begins).toBe(0);
  });

  it('race: the in-transaction recheck finds the winner', async () => {
    standardScenario();
    onSql(/SELECT id FROM fc_damage_assessments WITH \(UPDLOCK, HOLDLOCK\)/, () => { state.header = headerRow(); return [{ id: ASSESSMENT_ID }]; });
    const out = await openAssessment(await pool(), COND_IN, actor);
    expect(out.created).toBe(false);
    expect(callsMatching(/INSERT INTO fc_damage_assessments\b/)).toHaveLength(0);
    expect(audit.action).not.toHaveBeenCalled();
  });

  it('race: a unique violation returns the winner', async () => {
    standardScenario();
    onSql(/INSERT INTO fc_damage_assessments\b/, () => { state.header = headerRow(); return sqlError(2627); });
    const out = await openAssessment(await pool(), COND_IN, actor);
    expect(out.created).toBe(false);
    expect(db.rollbacks).toBe(1);
  });

  it('nothing billable → NO_CHARGE immediately', async () => {
    standardScenario({ marks: [], baseline: baselineRow({ fuel_eighths: 5 }) });
    onSql(/INSERT INTO fc_damage_assessments\b/, () => { state.header = headerRow({ status: 'NO_CHARGE' }); return []; });
    await openAssessment(await pool(), COND_IN, actor);
    expect(callsMatching(/INSERT INTO fc_damage_assessments\b/)[0].inputs).toMatchObject({ status: 'NO_CHARGE', subtotal: 0 });
    expect(callsMatching(/INSERT INTO fc_damage_assessment_lines/)).toHaveLength(0);
  });

  it('a coarse mark alone is still billable (the CCE assigns its panel)', async () => {
    standardScenario({ marks: [markRow('m9', { view: 'TOP', zone: 'Left side' })], baseline: baselineRow({ fuel_eighths: 5 }) });
    onSql(/INSERT INTO fc_damage_assessments\b/, () => { state.header = headerRow(); return []; });
    await openAssessment(await pool(), COND_IN, actor);
    expect(callsMatching(/INSERT INTO fc_damage_assessments\b/)[0].inputs).toMatchObject({ status: 'DRAFT' });
  });

  it('counter exhausted → SEQUENCE_EXHAUSTED; schema missing → NOT_READY', async () => {
    standardScenario();
    onSql(/MERGE fc_damage_assessment_counters/, sqlError(547));
    expect(await code(openAssessment(await pool(), COND_IN, actor))).toBe('SEQUENCE_EXHAUSTED');
    resetDb();
    resetDamageBillingSchemaCache();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    onSql(/OBJECT_ID\('fc_damage_assessment_options'\) IS NOT NULL/, [{ ready: 0 }]);
    expect(await code(openAssessment(await pool(), COND_IN, actor))).toBe('NOT_READY');
    err.mockRestore();
  });

  it('an unsigned check-in cannot be assessed', async () => {
    standardScenario({ cond: condRow({ locked_at: null }) });
    expect(await code(openAssessment(await pool(), COND_IN, actor))).toBe('NOT_ASSESSABLE');
  });
});

describe('saveAssessment', () => {
  beforeEach(() => {
    standardScenario();
    state.header = headerRow();
  });

  const update = () => callsMatching(/UPDATE fc_damage_assessments\s+SET price_table/)[0];

  it('a van or lorry cannot be priced on the Continental table (a car can)', async () => {
    standardScenario({ cond: condRow({ diagram_type: 'VAN' }), model: 'MERCEDES-BENZ SPRINTER 316' });
    expect(await code(save({ priceTable: 'CONTINENTAL' }))).toBe('INVALID');
    expect(db.begins).toBe(0);
    standardScenario({ model: 'BMW 216I' });
    expect(await code(save({ priceTable: 'CONTINENTAL' }))).toBe('ok');
  });

  it('a signed READY assessment that changes drops back to DRAFT and loses its signature + PDF', async () => {
    state.header = headerRow({ status: 'READY', signed_by_user_id: 7, signed_at: new Date(0), pdf_url: '/uploads/damage-settlements/x/y.pdf' });
    await save({ lineEdits: [{ lineKey: 'SCRATCH', amount: 200, reason: 'goodwill' }] });
    expect(update().inputs.status).toBe('DRAFT');
    for (const col of ['signed_by_user_id', 'signed_at', 'pdf_url']) {
      expect(update().sql).toContain(`${col} = CASE WHEN @status = 'READY' THEN ${col} ELSE NULL END`);
    }
  });

  it('lowering without a reason is INVALID; with a reason stays DRAFT and audits old → new', async () => {
    expect(await code(save({ lineEdits: [{ lineKey: 'SCRATCH', amount: 200 }] }))).toBe('INVALID');
    expect(db.begins).toBe(0);
    await save({ lineEdits: [{ lineKey: 'SCRATCH', amount: 200, reason: 'goodwill' }] });
    expect(update().inputs).toMatchObject({ status: 'DRAFT', needs_manager: false, subtotal: 225, rv: RV });
    expect(audit.patch).toHaveBeenCalledWith(actor, 'vehicle-checks', 'fc_damage_assessments', ASSESSMENT_ID,
      { 'line:SCRATCH': 'Scratch repair (1 panel) 200.00' }, expect.anything(),
      { 'line:SCRATCH': 'Scratch repair (1 panel) 225.00' }, expect.stringContaining('reason: goodwill'));
  });

  it('raising an engine-priced line → PENDING_MANAGER, needs_manager, raised line', async () => {
    await save({ lineEdits: [{ lineKey: 'SCRATCH', amount: 300, reason: 'deep gouge' }] });
    expect(update().inputs).toMatchObject({ status: 'PENDING_MANAGER', needs_manager: true });
    expect(update().sql).toContain('manager_approved_by = CASE WHEN @needs_manager = 1 THEN NULL');
    const lines = callsMatching(/INSERT INTO fc_damage_assessment_lines/)[0].inputs;
    expect(lines).toMatchObject({ kind0: 'SCRATCH', amount0: 300, engine_amount0: 225, raised0: true, adjust_reason0: 'deep gouge' });
    expect(callsMatching(/DELETE FROM fc_damage_assessment_lines/)[0].tx).toBe(true);
  });

  it('a manual line above $0 goes to a manager', async () => {
    await save({ manualLines: [{ id: 'ml1', label: 'Towing', amount: 500, reason: 'tow to yard' }] });
    expect(update().inputs).toMatchObject({ status: 'PENDING_MANAGER', needs_manager: true });
  });

  it('pricing a "price needed" line is not a raise', async () => {
    await save({ lineEdits: [{ lineKey: 'FUEL', amount: 60 }] });
    expect(update().inputs).toMatchObject({ status: 'DRAFT', needs_manager: false, subtotal: 310 });
  });

  it('removing an engine line needs a reason', async () => {
    expect(await code(save({ removedLines: [{ lineKey: 'FUEL', reason: ' ' }] }))).toBe('INVALID');
    await save({ removedLines: [{ lineKey: 'FUEL', reason: 'customer topped up' }] });
    const lines = callsMatching(/INSERT INTO fc_damage_assessment_lines/)[0].inputs;
    expect([lines.kind0, lines.kind1, lines.kind2]).toEqual(['SCRATCH', 'FUEL_SURCHARGE', undefined]);
    const options = JSON.parse(String(callsMatching(/fc_damage_assessment_options SET/)[0].inputs.options));
    expect(options.removedLines).toEqual([{ lineKey: 'FUEL', reason: 'customer topped up' }]);
  });

  it('client amounts are proposals: a tampered engine amount cannot change the engine price', async () => {
    await save({ priceTable: 'CONTINENTAL' });
    const lines = callsMatching(/INSERT INTO fc_damage_assessment_lines/)[0].inputs;
    expect(lines).toMatchObject({ kind0: 'SCRATCH', engine_amount0: 300, amount0: 300 });
  });

  it('panel overrides must name a new mark and a real panel', async () => {
    expect(await code(save({ panelOverrides: { nope: 'bonnet' } }))).toBe('INVALID');
    expect(await code(save({ panelOverrides: { m1: 'warp-core' } }))).toBe('INVALID');
  });

  it('stale row version → CONFLICT before any write', async () => {
    expect(await code(save({ rowVersion: RV2 }))).toBe('CONFLICT');
    expect(db.begins).toBe(0);
  });

  it('a concurrent save between read and write → CONFLICT, rolled back', async () => {
    onSql(/UPDATE fc_damage_assessments\s+SET price_table/, []);
    expect(await code(save({ lineEdits: [{ lineKey: 'FUEL', amount: 60 }] }))).toBe('CONFLICT');
    expect(db.rollbacks).toBe(1);
    expect(callsMatching(/INSERT INTO fc_damage_assessment_lines/)).toHaveLength(0);
  });

  it('only DRAFT / PENDING_MANAGER / READY are editable', async () => {
    state.header = headerRow({ status: 'SENT' });
    expect(await code(save())).toBe('BAD_STATUS');
    state.header = headerRow({ status: 'NO_CHARGE' });
    expect(await code(save())).toBe('BAD_STATUS');
  });

  it('after approval: same raise stays READY; a higher raise needs the manager again', async () => {
    state.header = headerRow({ status: 'READY', subtotal: '325.00', gst_amount: '29.25', total: '354.25' }, {
      lineEdits: [{ lineKey: 'SCRATCH', amount: 300, reason: 'deep' }], approvedRaises: { SCRATCH: 300 },
    });
    state.lines = CURRENT_LINES({ SCRATCH: 300 });
    await save({ lineEdits: [{ lineKey: 'SCRATCH', amount: 300, reason: 'deep' }] });
    expect(update().inputs).toMatchObject({ status: 'READY', needs_manager: false });
    resetDb();
    standardScenario();
    await save({ lineEdits: [{ lineKey: 'SCRATCH', amount: 320, reason: 'deeper' }] });
    expect(update().inputs).toMatchObject({ status: 'PENDING_MANAGER', needs_manager: true });
  });

  it('a READY assessment that changes goes back to DRAFT', async () => {
    state.header = headerRow({ status: 'READY' });
    await save({ lineEdits: [{ lineKey: 'FUEL', amount: 60 }] });
    expect(update().inputs).toMatchObject({ status: 'DRAFT' });
  });
});

describe('approveRaise / sendBack / markReady', () => {
  beforeEach(() => standardScenario());

  it('approve: PENDING_MANAGER → READY and remembers the approved amounts', async () => {
    state.header = headerRow({ status: 'PENDING_MANAGER', needs_manager: 1 });
    state.lines = [storedLine({ amount: '300.00', raised: 1 })];
    await approveRaise(P, ASSESSMENT_ID, RV, actor);
    const upd = callsMatching(/UPDATE fc_damage_assessments SET status = 'READY'/)[0];
    expect(upd).toMatchObject({ tx: true, inputs: { id: ASSESSMENT_ID, user_id: 7 } });
    expect(upd.sql).toContain('manager_approved_by = @user_id');
    const options = JSON.parse(String(callsMatching(/fc_damage_assessment_options SET/)[0].inputs.options));
    expect(options.approvedRaises).toEqual({ SCRATCH: 300 });
    expect(callsMatching(/FROM fc_damage_assessments a WITH \(UPDLOCK, HOLDLOCK\)/)).toHaveLength(1);
  });

  it('approve remembers a manual line under its manual key, so a later save keeps it approved', async () => {
    state.header = headerRow({ status: 'PENDING_MANAGER', needs_manager: 1 }, { manualLines: [{ id: 'ml1', label: 'Towing', amount: 500, reason: 'tow to yard' }] });
    state.lines = [storedLine({ amount: '225.00', raised: 0 }), storedLine({ kind: 'MANUAL', label: 'Towing', amount: '500.00', engine_amount: null, raised: 1 })];
    await approveRaise(P, ASSESSMENT_ID, RV, actor);
    const options = JSON.parse(String(callsMatching(/fc_damage_assessment_options SET/)[0].inputs.options));
    expect(options.approvedRaises).toEqual({ 'manual:ml1': 500 });
  });

  it('approve needs PENDING_MANAGER and the current version', async () => {
    state.header = headerRow({ status: 'DRAFT' });
    expect(await code(approveRaise(P, ASSESSMENT_ID, RV, actor))).toBe('BAD_STATUS');
    state.header = headerRow({ status: 'PENDING_MANAGER' });
    expect(await code(approveRaise(P, ASSESSMENT_ID, RV2, actor))).toBe('CONFLICT');
    state.header = null;
    expect(await code(approveRaise(P, ASSESSMENT_ID, RV, actor))).toBe('NOT_FOUND');
  });

  it('send back: → DRAFT with the manager note', async () => {
    state.header = headerRow({ status: 'PENDING_MANAGER', needs_manager: 1 });
    await sendBack(P, ASSESSMENT_ID, RV, 'Use the list price', actor);
    expect(callsMatching(/UPDATE fc_damage_assessments SET status = 'DRAFT'/)).toHaveLength(1);
    const options = JSON.parse(String(callsMatching(/fc_damage_assessment_options SET/)[0].inputs.options));
    expect(options.managerNote).toBe('Use the list price');
    expect(audit.action).toHaveBeenCalledWith(actor, expect.objectContaining({ summary: expect.stringContaining('Use the list price') }));
  });

  it('mark ready: refuses "price needed" lines and pending raises', async () => {
    state.header = headerRow();
    state.lines = [storedLine(), storedLine({ id: 'l2', kind: 'FUEL', amount: null, engine_amount: null })];
    expect(await code(markReady(P, ASSESSMENT_ID, RV, actor))).toBe('PRICE_NEEDED');
    state.header = headerRow({ needs_manager: 1 });
    expect(await code(markReady(P, ASSESSMENT_ID, RV, actor))).toBe('BAD_STATUS');
    state.header = headerRow();
    state.lines = [storedLine()];
    await markReady(P, ASSESSMENT_ID, RV, actor);
    expect(callsMatching(/UPDATE fc_damage_assessments SET status = 'READY'/)).toHaveLength(1);
  });
});

describe('getAssessment', () => {
  it('header + stored lines + recompute + evidence; NOT_FOUND when missing', async () => {
    standardScenario({ photos: [{ id: 'p1', mark_id: 'm1', kind: 'MARK', angle: null, url: '/uploads/a.jpg', created_at: null }] });
    expect(await code(getAssessment(P, ASSESSMENT_ID))).toBe('NOT_FOUND');
    state.header = headerRow({}, { approvedRaises: { SCRATCH: 1 } });
    state.lines = [storedLine()];
    const out = await getAssessment(P, ASSESSMENT_ID);
    expect(out).toMatchObject({ ref: 'DMG-2026-00007', rowVersion: RV, editable: true, status: 'DRAFT' });
    expect(out.options).not.toHaveProperty('approvedRaises');
    expect(out.recomputed.totals).toEqual({ subtotal: 250, gst: 22.5, total: 272.5, priceNeeded: true });
    expect(out.recomputed.outOfDate).toBe(true);
    expect(out.inputs.photos.map((p) => p.id)).toEqual(['p1']);
  });
});

describe('M5 review fixes', () => {
  const update = () => callsMatching(/UPDATE fc_damage_assessments\s+SET price_table/)[0];
  const insertedLines = () => callsMatching(/INSERT INTO fc_damage_assessment_lines/)[0].inputs;
  const COARSE = markRow('m9', { view: 'TOP', zone: 'Left side' });

  it('D2: pricing a "price needed" line above the $300 threshold goes to a manager; the view carries the threshold', async () => {
    standardScenario();
    state.header = headerRow();
    expect(await code(save({ lineEdits: [{ lineKey: 'FUEL', amount: 350 }] }))).toBe('INVALID');
    await save({ lineEdits: [{ lineKey: 'FUEL', amount: 350, reason: 'tank run dry, jerry cans' }] });
    expect(update().inputs).toMatchObject({ status: 'PENDING_MANAGER', needs_manager: true });
    expect(insertedLines()).toMatchObject({ kind1: 'FUEL', amount1: 350, raised1: true });
    resetDb();
    standardScenario();
    await save({ lineEdits: [{ lineKey: 'FUEL', amount: 300 }] });
    expect(update().inputs).toMatchObject({ status: 'DRAFT', needs_manager: false });
    expect((await getAssessment(P, ASSESSMENT_ID)).priceNeededManagerThreshold).toBe(300);
  });

  it('#1: an unassigned coarse mark blocks mark ready (COARSE_MARKS_UNASSIGNED, marks listed) and signing; vehicle → Pending Repair', async () => {
    standardScenario({ marks: [markRow('m1'), COARSE] });
    state.header = headerRow();
    state.lines = [storedLine()];
    const err = await markReady(P, ASSESSMENT_ID, RV, actor).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DamageBillingError);
    expect(err).toMatchObject({ code: 'COARSE_MARKS_UNASSIGNED', status: 409, issues: [{ path: 'panelOverrides.m9' }] });
    expect(callsMatching(/UPDATE fc_damage_assessments SET status = 'READY'/)).toHaveLength(0);
    const view = await getAssessment(P, ASSESSMENT_ID);
    expect(view.recomputed.coarseMarkIds).toEqual(['m9']);
    expect(view.canSign).toBe(false);
    standardScenario({ marks: [COARSE], baseline: baselineRow({ fuel_eighths: 5 }) });
    expect((await getAssessment(P, ASSESSMENT_ID)).suggestedStatus).toBe('Pending Repair');
  });

  it('#1: once the coarse mark has a panel, mark ready goes through', async () => {
    standardScenario({ marks: [markRow('m1'), COARSE] });
    state.header = headerRow({}, { panelOverrides: { m9: 'front-door-l' } });
    state.lines = [storedLine()];
    await markReady(P, ASSESSMENT_ID, RV, actor);
    expect(callsMatching(/UPDATE fc_damage_assessments SET status = 'READY'/)).toHaveLength(1);
  });

  it('#2: a save with no edits on an out-of-date signed READY assessment counts as changed → DRAFT, signature + PDF cleared', async () => {
    standardScenario();
    state.header = headerRow({ status: 'READY', signed_by_user_id: 7, signed_at: new Date(0), pdf_url: '/uploads/damage-settlements/x/y.pdf' });
    state.lines = CURRENT_LINES({ SCRATCH: 200 }); // stored before the rate card moved to 225
    await save();
    expect(update().inputs.status).toBe('DRAFT');
    expect(insertedLines()).toMatchObject({ amount0: 225 });
  });

  it('#2: an up-to-date READY assessment saved unchanged stays READY', async () => {
    standardScenario();
    state.header = headerRow({ status: 'READY', subtotal: '250.00', gst_amount: '22.50', total: '272.50' });
    state.lines = CURRENT_LINES();
    await save();
    expect(update().inputs.status).toBe('READY');
  });

  it('#4: sticker panels are stored in the options and priced by band; more than 6 is "price needed"', async () => {
    standardScenario();
    state.header = headerRow();
    await save({ stickerPanels: 3 });
    expect(insertedLines()).toMatchObject({ kind1: 'STICKER', amount1: 100 });
    expect(JSON.parse(String(callsMatching(/fc_damage_assessment_options SET/)[0].inputs.options)).stickerPanels).toBe(3);
    resetDb();
    standardScenario();
    await save({ stickerPanels: 7 });
    expect(insertedLines()).toMatchObject({ kind1: 'STICKER', amount1: null });
  });

  it('#5: approval keys a missing item by its stored rate code', async () => {
    // Computed half: a Qty 1 -> Missing key set is priced as a KEYS line keyed by its rate code.
    standardScenario({ marks: [], baseline: baselineRow({ fuel_eighths: 5 }), formData: { 'open.remoteKeySet': 'Qty 1', 'close.remoteKeySet': 'Missing' } });
    state.header = headerRow();
    await save();
    // The default rate card has no price for a remote key set (rate null) → a "price needed" line.
    expect(insertedLines()).toMatchObject({ kind0: 'KEYS', code0: 'KEY_REMOTE_SET', quantity0: 1, unit_rate0: null, engine_amount0: null, amount0: null });
    expect(insertedLines().kind1).toBeUndefined(); // one line for the key set
    resetDb();
    standardScenario();
    state.header = headerRow({ status: 'PENDING_MANAGER', needs_manager: 1 });
    state.lines = [storedLine({ kind: 'KEYS', label: 'Missing: renamed', mark_ids: '[]', panel_ids: '[]', code: 'KEY_REMOTE_SET', amount: '500.00', raised: 1 })];
    await approveRaise(P, ASSESSMENT_ID, RV, actor);
    const options = JSON.parse(String(callsMatching(/fc_damage_assessment_options SET/).at(-1)!.inputs.options));
    expect(options.approvedRaises).toEqual({ 'KEYS:KEY_REMOTE_SET': 500 });
  });

  it('#5: a key count dropping Qty 2 → Qty 1 is one KEY_REMOTE_SET line at quantity 1, priced from the rate card', async () => {
    const priced = DB_RATES.map((r) => (r.code === 'KEY_REMOTE_SET' ? { ...r, rate: 150 } : r));
    standardScenario({ marks: [], baseline: baselineRow({ fuel_eighths: 5 }), formData: { 'open.remoteKeySet': 'Qty 2', 'close.remoteKeySet': 'Qty 1' }, rates: priced });
    state.header = headerRow();
    await save();
    expect(insertedLines()).toMatchObject({ kind0: 'KEYS', code0: 'KEY_REMOTE_SET', quantity0: 1, unit_rate0: 150, engine_amount0: 150, amount0: 150 });
    expect(insertedLines().kind1).toBeUndefined();
    expect(callsMatching(/UPDATE fc_damage_assessments\s+SET price_table/)[0].inputs).toMatchObject({ subtotal: 150 });
  });

  it('#6: a claimed send makes the assessment read-only (SEND_IN_PROGRESS) and not editable in the view', async () => {
    standardScenario();
    state.header = headerRow({ status: 'READY', send_claimed_at: new Date(), send_claimed_by: 7, send_claim_active: 1 });
    expect(await code(save())).toBe('SEND_IN_PROGRESS');
    expect(db.begins).toBe(0);
    expect((await getAssessment(P, ASSESSMENT_ID)).editable).toBe(false);
    state.header = headerRow({ status: 'READY', send_claimed_at: new Date(0), send_claimed_by: 7, send_claim_active: 0 });
    expect((await getAssessment(P, ASSESSMENT_ID)).editable).toBe(true);
  });

  it('#7: customerMissing in the view; the CCE sets a customer code (checked against fc_customers, audited)', async () => {
    standardScenario();
    state.header = headerRow({ customer_code: null, customer_name: null });
    expect((await getAssessment(P, ASSESSMENT_ID)).customerMissing).toBe(true);
    onSql(/FROM fc_customers WHERE customer_code = @code/, (inputs) => (inputs.code === 'C042' ? [{ customer_code: 'C042', customer_name: 'Beta Pte Ltd' }] : []));
    expect(await code(save({ customerCode: 'NOPE' }))).toBe('INVALID');
    expect(db.begins).toBe(0);
    await save({ customerCode: 'C042' });
    expect(update().inputs).toMatchObject({ customer_code: 'C042', customer_name: 'Beta Pte Ltd' });
    expect(audit.patch).toHaveBeenCalledWith(actor, 'vehicle-checks', 'fc_damage_assessments', ASSESSMENT_ID,
      { customer_code: 'C042' }, expect.anything(), { customer_code: '' }, expect.stringContaining('customer_code'));
  });

  it('#7: without a customer code in the body the stored customer is kept', async () => {
    standardScenario();
    state.header = headerRow();
    await save();
    expect(update().inputs).toMatchObject({ customer_code: 'C001', customer_name: 'Acme Pte Ltd' });
  });

  it('#11: reopen moves NO_CHARGE → DRAFT (audited); other statuses are refused', async () => {
    standardScenario();
    state.header = headerRow({ status: 'NO_CHARGE' });
    await reopenAssessment(P, ASSESSMENT_ID, RV, actor);
    expect(callsMatching(/UPDATE fc_damage_assessments SET status = 'DRAFT'/)[0]).toMatchObject({ tx: true });
    expect(audit.action).toHaveBeenCalledWith(actor, expect.objectContaining({ summary: expect.stringContaining('Reopened') }));
    state.header = headerRow({ status: 'DRAFT' });
    expect(await code(reopenAssessment(P, ASSESSMENT_ID, RV, actor))).toBe('BAD_STATUS');
  });
});
