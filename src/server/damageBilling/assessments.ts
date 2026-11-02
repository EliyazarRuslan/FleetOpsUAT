// CCE damage assessments (spec 2026-10-26 §5–§7, §10): open (idempotent, one
// per condition), read with a fresh engine recompute, save CCE adjustments,
// manager approve / send back, mark ready. The server ALWAYS recomputes the
// engine from source data and replays the stored options; client amounts are
// proposals only. Every write runs in one transaction under UPDLOCK on the
// header row and checks the client's row_version (mismatch → 409 CONFLICT).
import { randomUUID } from 'crypto';
import { sql } from '@/lib/db';
import {
  applyAdjustments, canSign, EDITABLE_STATUSES, EMPTY_OPTIONS, hasUnapprovedRaise, lineKeyOf, manualLineKey, statusAfterSave, totalsOf,
  type AdjustedLine, type AdjustResult, type AssessmentOptions, type AssessmentTotals,
} from '@/lib/damageBilling/adjustments';
import type { SaveAssessmentInput } from '@/lib/damageBilling/assessmentSchemas';
import { priceAssessment, type EngineResult } from '@/lib/damageBilling/engine';
import type { RateRow } from '@/lib/damageBilling/engineTypes';
import { isBodyPanel } from '@/lib/damageBilling/panels';
import { suggestedVehicleStatus, type VehicleStatusChoice } from '@/lib/damageBilling/settlement';
import type { AssessmentStatus, PriceTable } from '@/lib/damageBilling/types';
import { getNumberSetting } from '@/server/appSettings';
import { logActionAudit, logPatchAudit } from '@/server/audit';
import {
  findAssessmentIdByCondition, readHeader, readLines, replaceLines, sameVersion, writeOptions, type AssessmentHeader, type StoredLine,
} from './assessmentRows';
import { conflict, DamageBillingError } from './errors';
import { loadAssessmentInputs, type AssessmentInputs } from './inputs';
import { listRates } from './rates';
import { allocateAssessmentRef } from './refNo';
import { rows, trimmedOrNull } from '@/server/vendorPortal/sqlRows';
import { defaultRecipients, readLinkedCharge, type LinkedCharge } from './settleRows';
import { hasDamageBillingSchema } from './schema';
import { inDamageTransaction, isUniqueViolation, type Exec } from './txn';

export type Pool = sql.ConnectionPool;
export type Actor = { userId: number; email: string; fullName?: string };

export const MODULE = 'vehicle-checks';
export const TABLE = 'fc_damage_assessments';

export const readExec = (pool: Pool): Exec => () => pool.request();

export async function requireSchema(pool: Pool): Promise<void> {
  if (!(await hasDamageBillingSchema(pool))) throw new DamageBillingError('NOT_READY', 'Damage billing is not set up yet');
}

async function loadRates(pool: Pool): Promise<RateRow[]> {
  const card = await listRates(pool);
  if (!card.ready) throw new DamageBillingError('NOT_READY', 'Damage billing is not set up yet');
  return card.rates;
}

/** The settings pricing depends on: GST and the "price needed" manager threshold (D2). */
export interface PricingSettings { gstRate: number; priceNeededThreshold: number }

export async function loadPricingSettings(): Promise<PricingSettings> {
  const [gstRate, priceNeededThreshold] = await Promise.all([
    getNumberSetting('damage_billing.gst_rate'),
    getNumberSetting('damage_billing.price_needed_manager_threshold'),
  ]);
  return { gstRate, priceNeededThreshold };
}

interface PricingParams { priceTable: PriceTable; mileageAllowanceKm: number | null; options: AssessmentOptions }

export interface Priced { engine: EngineResult; adjusted: AdjustResult; totals: AssessmentTotals }

/** Engine run + replayed adjustments for one set of CCE choices. */
export function price(inputs: AssessmentInputs, p: PricingParams, rates: readonly RateRow[], settings: PricingSettings): Priced {
  const engine = priceAssessment({
    marks: inputs.marks.map((m) => ({ ...m, panelOverride: p.options.panelOverrides[m.id] ?? null })),
    diagramType: inputs.diagramType,
    compare: inputs.compare,
    checklist: inputs.checklist,
    rates,
    priceTable: p.priceTable,
    mileageAllowanceKm: p.mileageAllowanceKm,
    panelBeatingPanelIds: p.options.panelBeatingPanelIds,
    stickerPanels: p.options.stickerPanels ?? 0,
    gstRate: settings.gstRate,
  });
  const adjusted = applyAdjustments(engine.lines, p.options, settings.priceNeededThreshold);
  return { engine, adjusted, totals: totalsOf(adjusted.lines, settings.gstRate) };
}

/** Broad (coarse) marks with no panel would go unbilled: refuse until the CCE assigns them (fix #1). */
export function assertCoarseAssigned(coarseMarkIds: readonly string[], marks: AssessmentInputs['marks']): void {
  if (coarseMarkIds.length === 0) return;
  const issues = coarseMarkIds.map((id) => {
    const m = marks.find((x) => x.id === id);
    return { path: `panelOverrides.${id}`, message: `${m?.zoneLabel || 'Broad mark'}: choose the panel it is on` };
  });
  throw new DamageBillingError(
    'COARSE_MARKS_UNASSIGNED',
    `Choose the panel for ${coarseMarkIds.length === 1 ? 'the broad mark' : `${coarseMarkIds.length} broad marks`} first — otherwise ${coarseMarkIds.length === 1 ? 'it is' : 'they are'} not billed`,
    issues, { markIds: coarseMarkIds.join(',') },
  );
}

// ---------------------------------------------------------------- read

export interface AssessmentView extends Omit<AssessmentHeader, 'options' | 'pdfUrl'> {
  options: Omit<AssessmentOptions, 'approvedRaises'>;
  /** A signed PDF is stored (GET …/pdf); its private url never leaves the server. */
  pdfReady: boolean;
  /** Available when no bodywork / workshop line, else Pending Repair (spec §7). */
  suggestedStatus: VehicleStatusChoice;
  /** The DRAFT Customer Charge raised on send. */
  charge: LinkedCharge | null;
  /** Prefill for the send dialog (voucher customer copy email, then customer master). */
  defaultRecipients: string[];
  /** No customer on the agreement: the CCE must set one before sending (fix #7). */
  customerMissing: boolean;
  /** Pricing a "price needed" line above this needs a manager (D2) — the drawer preview mirrors it. */
  priceNeededManagerThreshold: number;
  /** Persisted lines (authoritative once SENT). */
  lines: StoredLine[];
  /** Fresh engine run with the stored options and today's rate card. */
  recomputed: {
    lines: AdjustedLine[];
    removed: AdjustResult['removed'];
    coarseMarkIds: string[];
    totals: AssessmentTotals;
    /** Stored lines differ from the recompute (e.g. the rate card changed). */
    outOfDate: boolean;
  };
  editable: boolean;
  canSign: boolean;
  inputs: Pick<AssessmentInputs, 'diagramType' | 'marks' | 'readings' | 'compareDetail' | 'checklist' | 'vehicle' | 'photos' | 'capturedAt' | 'lockedAt' | 'checkOutAt'>;
}

const sameAmounts = (stored: readonly StoredLine[], fresh: readonly AdjustedLine[]): boolean =>
  stored.length === fresh.length
  && stored.every((s, i) => s.kind === fresh[i].kind && s.amount === fresh[i].amount && s.label === fresh[i].label);

/** Stored lines and header totals still match a fresh computation (else the rate card / GST moved: fix #2). */
const storedMatches = (header: AssessmentHeader, stored: readonly StoredLine[], fresh: Priced): boolean =>
  sameAmounts(stored, fresh.adjusted.lines)
  && header.subtotal === fresh.totals.subtotal && header.gstAmount === fresh.totals.gst && header.total === fresh.totals.total;

export async function getAssessment(pool: Pool, id: string): Promise<AssessmentView> {
  await requireSchema(pool);
  const exec = readExec(pool);
  const header = await readHeader(exec, id);
  if (!header) throw new DamageBillingError('NOT_FOUND', 'Assessment not found');
  const [lines, inputs, rates, settings, charge, recipients] = await Promise.all([
    readLines(exec, id),
    loadAssessmentInputs(exec, header.conditionId),
    loadRates(pool),
    loadPricingSettings(),
    readLinkedCharge(exec, header.chargeId),
    defaultRecipients(exec, header.voucherId, header.customerCode),
  ]);
  const fresh = price(inputs, header, rates, settings);
  const { approvedRaises: _approved, ...options } = header.options;
  const { pdfUrl, ...rest } = header;
  // A claimed send freezes the assessment until it is recorded (or the claim goes stale).
  const editable = EDITABLE_STATUSES.has(header.status) && !header.sendClaimActive;
  return {
    ...rest,
    options,
    pdfReady: pdfUrl !== null,
    suggestedStatus: suggestedVehicleStatus(lines, fresh.engine.coarseMarkIds),
    charge,
    defaultRecipients: recipients,
    customerMissing: header.customerCode === null,
    priceNeededManagerThreshold: settings.priceNeededThreshold,
    lines,
    recomputed: {
      lines: fresh.adjusted.lines,
      removed: fresh.adjusted.removed,
      coarseMarkIds: fresh.engine.coarseMarkIds,
      totals: fresh.totals,
      outOfDate: editable && !storedMatches(header, lines, fresh),
    },
    editable,
    canSign: canSign(header.status, fresh.adjusted.lines, fresh.engine.coarseMarkIds),
    inputs: {
      diagramType: inputs.diagramType, marks: inputs.marks, readings: inputs.readings, compareDetail: inputs.compareDetail,
      checklist: inputs.checklist, vehicle: inputs.vehicle, photos: inputs.photos,
      capturedAt: inputs.capturedAt, lockedAt: inputs.lockedAt, checkOutAt: inputs.checkOutAt,
    },
  };
}

// ---------------------------------------------------------------- open

async function insertAssessment(
  exec: Exec, id: string, inputs: AssessmentInputs, priced: Priced, status: AssessmentStatus, settings: PricingSettings, actor: Actor,
): Promise<string> {
  const ref = await allocateAssessmentRef(exec);
  await exec()
    .input('id', sql.NVarChar(100), id)
    .input('ref', sql.NVarChar(20), ref)
    .input('condition_id', sql.NVarChar(100), inputs.conditionId)
    .input('voucher_id', sql.Int, inputs.voucherId)
    .input('vehicle_number', sql.NVarChar(50), inputs.vehicleNumber)
    .input('agreement_no', sql.NVarChar(50), inputs.agreementNo)
    .input('customer_code', sql.NVarChar(50), inputs.customerCode)
    .input('customer_name', sql.NVarChar(200), inputs.customerName?.slice(0, 200) ?? null)
    .input('price_table', sql.VarChar(12), inputs.vehicle.priceTable)
    .input('status', sql.VarChar(16), status)
    .input('subtotal', sql.Decimal(12, 2), priced.totals.subtotal)
    .input('gst_rate', sql.Decimal(5, 4), settings.gstRate)
    .input('gst_amount', sql.Decimal(12, 2), priced.totals.gst)
    .input('total', sql.Decimal(12, 2), priced.totals.total)
    .input('user_id', sql.Int, actor.userId)
    .query(`
      INSERT INTO fc_damage_assessments
        (id, ref, condition_id, voucher_id, vehicle_number, agreement_no, customer_code, customer_name, price_table,
         status, subtotal, gst_rate, gst_amount, total, needs_manager, created_by_user_id)
      VALUES (@id, @ref, @condition_id, @voucher_id, @vehicle_number, @agreement_no, @customer_code, @customer_name, @price_table,
              @status, @subtotal, @gst_rate, @gst_amount, @total, 0, @user_id)`);
  await writeOptions(exec, id, EMPTY_OPTIONS);
  await replaceLines(exec, id, priced.adjusted.lines, randomUUID);
  return ref;
}

/**
 * Create the assessment for a locked close-rental check-in, or return the
 * existing one (UNIQUE condition_id; a racing create loses and gets the
 * winner's). Nothing billable (no lines, no coarse marks) → NO_CHARGE at once.
 */
export async function openAssessment(pool: Pool, conditionId: string, actor: Actor): Promise<{ created: boolean; assessment: AssessmentView }> {
  await requireSchema(pool);
  const existing = await findAssessmentIdByCondition(readExec(pool), conditionId);
  if (existing) return { created: false, assessment: await getAssessment(pool, existing) };

  const [inputs, rates, settings] = await Promise.all([
    loadAssessmentInputs(readExec(pool), conditionId), loadRates(pool), loadPricingSettings(),
  ]);
  const priced = price(inputs, { priceTable: inputs.vehicle.priceTable, mileageAllowanceKm: null, options: EMPTY_OPTIONS }, rates, settings);
  const billable = priced.adjusted.lines.length > 0 || priced.engine.coarseMarkIds.length > 0;
  const status: AssessmentStatus = billable ? 'DRAFT' : 'NO_CHARGE';

  let outcome: { id: string; ref: string | null };
  try {
    outcome = await inDamageTransaction(pool, async (exec) => {
      const dup = await findAssessmentIdByCondition(exec, conditionId, true);
      if (dup) return { id: dup, ref: null };
      const id = randomUUID();
      return { id, ref: await insertAssessment(exec, id, inputs, priced, status, settings, actor) };
    }, 'open');
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const winner = await findAssessmentIdByCondition(readExec(pool), conditionId);
    if (!winner) throw error;
    outcome = { id: winner, ref: null };
  }
  if (outcome.ref) {
    await logActionAudit(actor, {
      action: 'CREATE', module: MODULE, recordTable: TABLE, recordId: outcome.id,
      summary: `Opened damage assessment ${outcome.ref} (${status}, ${priced.adjusted.lines.length} lines, subtotal ${priced.totals.subtotal.toFixed(2)})`,
    });
  }
  return { created: outcome.ref !== null, assessment: await getAssessment(pool, outcome.id) };
}

// ---------------------------------------------------------------- save

function validatePanelChoices(inputs: AssessmentInputs, input: SaveAssessmentInput): void {
  const markIds = new Set(inputs.marks.map((m) => m.id));
  const issues = [
    ...Object.entries(input.panelOverrides).flatMap(([markId, panelId]) => [
      ...(markIds.has(markId) ? [] : [{ path: `panelOverrides.${markId}`, message: 'Not a new mark on this check-in' }]),
      ...(isBodyPanel(inputs.diagramType, panelId) ? [] : [{ path: `panelOverrides.${markId}`, message: `Unknown panel ${panelId}` }]),
    ]),
    ...input.panelBeatingPanelIds.flatMap((p, i) =>
      isBodyPanel(inputs.diagramType, p) ? [] : [{ path: `panelBeatingPanelIds.${i}`, message: `Unknown panel ${p}` }]),
    // Vans and lorries always bill on the Asian table, whatever the make (spec §2).
    ...(inputs.vehicle.vanOrLorry && input.priceTable !== 'ASIAN'
      ? [{ path: 'priceTable', message: 'Vans and lorries are always priced on the Asian table' }]
      : []),
  ];
  if (issues.length) throw new DamageBillingError('INVALID', issues[0].message, issues);
}

const fmt = (n: number | null): string => (n === null ? 'price needed' : n.toFixed(2));

interface AuditChange { field: string; from: string; to: string; reason: string | null }

/** Effective line changes (old choices vs new choices, both on today's engine) + header changes. */
function diffChanges(header: AssessmentHeader, oldP: Priced, next: PricingParams, newP: Priced): AuditChange[] {
  const changes: AuditChange[] = [];
  if (header.priceTable !== next.priceTable) changes.push({ field: 'price_table', from: header.priceTable, to: next.priceTable, reason: null });
  if (header.mileageAllowanceKm !== next.mileageAllowanceKm) {
    changes.push({ field: 'mileage_allowance_km', from: String(header.mileageAllowanceKm ?? ''), to: String(next.mileageAllowanceKm ?? ''), reason: null });
  }
  const before = new Map(oldP.adjusted.lines.map((l) => [l.lineKey, l]));
  const after = new Map(newP.adjusted.lines.map((l) => [l.lineKey, l]));
  for (const [key, l] of after) {
    const o = before.get(key);
    if (!o) changes.push({ field: `line:${key}`, from: '(none)', to: `${l.label} ${fmt(l.amount)}`, reason: l.adjustReason });
    else if (o.amount !== l.amount || o.label !== l.label) {
      changes.push({ field: `line:${key}`, from: `${o.label} ${fmt(o.amount)}`, to: `${l.label} ${fmt(l.amount)}`, reason: l.adjustReason });
    }
  }
  const removedNow = new Map(newP.adjusted.removed.map((r) => [r.lineKey, r]));
  for (const [key, o] of before) {
    if (after.has(key)) continue;
    changes.push({ field: `line:${key}`, from: `${o.label} ${fmt(o.amount)}`, to: '(removed)', reason: removedNow.get(key)?.removeReason ?? null });
  }
  return changes;
}

function nextOptions(header: AssessmentHeader, input: SaveAssessmentInput, dropped: ReadonlySet<string>): AssessmentOptions {
  return {
    panelBeatingPanelIds: [...new Set(input.panelBeatingPanelIds)],
    panelOverrides: input.panelOverrides,
    lineEdits: input.lineEdits.filter((e) => !dropped.has(e.lineKey)),
    manualLines: input.manualLines,
    removedLines: input.removedLines.filter((r) => !dropped.has(r.lineKey)),
    approvedRaises: header.options.approvedRaises,
    managerNote: header.options.managerNote,
    stickerPanels: input.stickerPanels && input.stickerPanels > 0 ? input.stickerPanels : null,
  };
}

interface Customer { code: string | null; name: string | null }

/** The customer after this save: a hand-set code must exist on the customer master (fix #7). */
async function customerAfterSave(pool: Pool, header: AssessmentHeader, code: string | undefined): Promise<Customer> {
  if (code === undefined || code === header.customerCode) return { code: header.customerCode, name: header.customerName };
  const r = rows(await pool.request().input('code', sql.NVarChar(50), code)
    .query('SELECT TOP 1 customer_code, customer_name FROM fc_customers WHERE customer_code = @code'))[0];
  if (!r) throw new DamageBillingError('INVALID', `Customer ${code} is not on the customer master`, [{ path: 'customerCode', message: 'Unknown customer code' }]);
  return { code: trimmedOrNull(r.customer_code) ?? code, name: trimmedOrNull(r.customer_name) };
}

const sendInProgress = (): DamageBillingError =>
  new DamageBillingError('SEND_IN_PROGRESS', 'This settlement is being sent — wait for it to finish, then reload');

async function auditChanges(actor: Actor, id: string, changes: readonly AuditChange[], statusFrom: string, statusTo: string): Promise<void> {
  const all = statusFrom === statusTo ? changes : [...changes, { field: 'status', from: statusFrom, to: statusTo, reason: null }];
  await Promise.all(all.map((c) => logPatchAudit(actor, MODULE, TABLE, id, { [c.field]: c.to }, { [c.field]: c.field }, { [c.field]: c.from },
    c.reason ? `${c.field}: ${c.from} → ${c.to} (reason: ${c.reason})` : `${c.field}: ${c.from} → ${c.to}`)));
}

/**
 * Save the CCE's choices. The input is the full desired state (as returned by
 * getAssessment). Recompute → replay → validate (lower / raise / remove need a
 * reason) → status (unapproved raise → PENDING_MANAGER) → persist header,
 * options and lines in one transaction → audit every effective change.
 */
export async function saveAssessment(pool: Pool, id: string, input: SaveAssessmentInput, actor: Actor): Promise<AssessmentView> {
  await requireSchema(pool);
  const header = await readHeader(readExec(pool), id);
  if (!header) throw new DamageBillingError('NOT_FOUND', 'Assessment not found');
  if (!EDITABLE_STATUSES.has(header.status)) throw new DamageBillingError('BAD_STATUS', `A ${header.status} assessment can no longer be edited`);
  if (header.sendClaimActive) throw sendInProgress();
  if (!sameVersion(header.rowVersion, input.rowVersion)) throw conflict();

  const [inputs, rates, settings, stored, customer] = await Promise.all([
    loadAssessmentInputs(readExec(pool), header.conditionId), loadRates(pool), loadPricingSettings(),
    readLines(readExec(pool), id), customerAfterSave(pool, header, input.customerCode),
  ]);
  validatePanelChoices(inputs, input);
  const probe = price(inputs, { priceTable: input.priceTable, mileageAllowanceKm: input.mileageAllowanceKm, options: nextOptions(header, input, new Set()) }, rates, settings);
  if (probe.adjusted.issues.length) throw new DamageBillingError('INVALID', probe.adjusted.issues[0].message, probe.adjusted.issues);
  const next: PricingParams = {
    priceTable: input.priceTable,
    mileageAllowanceKm: input.mileageAllowanceKm,
    options: nextOptions(header, input, new Set(probe.adjusted.droppedKeys)),
  };
  const priced = price(inputs, next, rates, settings);
  const changes = [
    ...diffChanges(header, price(inputs, header, rates, settings), next, priced),
    ...(customer.code !== header.customerCode
      ? [{ field: 'customer_code', from: header.customerCode ?? '', to: customer.code ?? '', reason: null }]
      : []),
  ];
  const optionsChanged = JSON.stringify(header.options) !== JSON.stringify(next.options);
  // What is stored no longer matches today's rate card / GST: the save reprices it, so a signature cannot stand.
  const repriced = !storedMatches(header, stored, priced);
  const unapproved = hasUnapprovedRaise(priced.adjusted.lines);
  const status = statusAfterSave(header.status, unapproved, changes.length > 0 || optionsChanged || repriced);

  await inDamageTransaction(pool, async (exec) => {
    const locked = await readHeader(exec, id, true);
    if (!locked || !sameVersion(locked.rowVersion, input.rowVersion)) throw conflict();
    if (!EDITABLE_STATUSES.has(locked.status)) throw new DamageBillingError('BAD_STATUS', `A ${locked.status} assessment can no longer be edited`);
    if (locked.sendClaimActive) throw sendInProgress();
    const r = await exec()
      .input('id', sql.NVarChar(100), id)
      .input('rv', sql.VarChar(18), locked.rowVersion)
      .input('price_table', sql.VarChar(12), next.priceTable)
      .input('allowance', sql.Int, next.mileageAllowanceKm)
      .input('status', sql.VarChar(16), status)
      .input('subtotal', sql.Decimal(12, 2), priced.totals.subtotal)
      .input('gst_rate', sql.Decimal(5, 4), settings.gstRate)
      .input('gst_amount', sql.Decimal(12, 2), priced.totals.gst)
      .input('total', sql.Decimal(12, 2), priced.totals.total)
      .input('needs_manager', sql.Bit, unapproved)
      .input('customer_code', sql.NVarChar(50), customer.code)
      .input('customer_name', sql.NVarChar(200), customer.name?.slice(0, 200) ?? null)
      .query(`
        UPDATE fc_damage_assessments
        SET price_table = @price_table, mileage_allowance_km = @allowance, status = @status,
            customer_code = @customer_code, customer_name = @customer_name,
            subtotal = @subtotal, gst_rate = @gst_rate, gst_amount = @gst_amount, total = @total,
            needs_manager = @needs_manager,
            -- A signature (and its PDF) only stands while the assessment stays READY unchanged.
            signed_by_user_id = CASE WHEN @status = 'READY' THEN signed_by_user_id ELSE NULL END,
            signed_at = CASE WHEN @status = 'READY' THEN signed_at ELSE NULL END,
            pdf_url = CASE WHEN @status = 'READY' THEN pdf_url ELSE NULL END,
            manager_approved_by = CASE WHEN @needs_manager = 1 THEN NULL ELSE manager_approved_by END,
            manager_approved_at = CASE WHEN @needs_manager = 1 THEN NULL ELSE manager_approved_at END,
            updated_at = GETDATE()
        OUTPUT CONVERT(VARCHAR(18), inserted.row_version, 1) AS row_version
        WHERE id = @id AND CONVERT(VARCHAR(18), row_version, 1) = @rv`);
    if (!r.recordset[0]) throw conflict();
    await writeOptions(exec, id, next.options);
    await replaceLines(exec, id, priced.adjusted.lines, randomUUID);
  }, 'save');

  await auditChanges(actor, id, [
    ...changes,
    ...probe.adjusted.droppedKeys.map((k) => ({ field: `line:${k}`, from: 'edit', to: '(dropped: line no longer priced)', reason: null })),
  ], header.status, status);
  return getAssessment(pool, id);
}

// ---------------------------------------------------------------- manager / ready

interface Transition {
  label: string;
  from: readonly AssessmentStatus[];
  /** Extra checks + the SET clause and inputs for the update; may rewrite options. */
  apply: (exec: Exec, header: AssessmentHeader) => Promise<{ set: string; inputs?: (req: sql.Request) => void; options?: AssessmentOptions }>;
  summary: (header: AssessmentHeader) => string;
}

async function transition(pool: Pool, id: string, rowVersion: string, actor: Actor, t: Transition): Promise<AssessmentView> {
  await requireSchema(pool);
  const done = await inDamageTransaction(pool, async (exec) => {
    const header = await readHeader(exec, id, true);
    if (!header) throw new DamageBillingError('NOT_FOUND', 'Assessment not found');
    if (!sameVersion(header.rowVersion, rowVersion)) throw conflict();
    if (!t.from.includes(header.status)) throw new DamageBillingError('BAD_STATUS', `Cannot ${t.label} a ${header.status} assessment`);
    const change = await t.apply(exec, header);
    const req = exec().input('id', sql.NVarChar(100), id).input('user_id', sql.Int, actor.userId);
    change.inputs?.(req);
    await req.query(`UPDATE fc_damage_assessments SET ${change.set}, updated_at = GETDATE() WHERE id = @id`);
    if (change.options) await writeOptions(exec, id, change.options);
    return header;
  }, t.label);
  await logActionAudit(actor, { action: 'UPDATE', module: MODULE, recordTable: TABLE, recordId: id, summary: t.summary(done) });
  return getAssessment(pool, id);
}

/**
 * The adjustment key of each stored line. Lines are stored in
 * applyAdjustments order — engine lines, then the CCE's manual lines in
 * options order — so the last rows are the manual lines, keyed by their ids.
 */
function storedLineKeys(lines: readonly StoredLine[], manualIds: readonly string[]): string[] {
  const firstManual = lines.length - manualIds.length;
  return lines.map((l, i) => (i >= firstManual ? manualLineKey(manualIds[i - firstManual]) : lineKeyOf(l)));
}

/** Manager: approve the raised lines → READY; the approved amounts are remembered. */
export function approveRaise(pool: Pool, id: string, rowVersion: string, actor: Actor): Promise<AssessmentView> {
  return transition(pool, id, rowVersion, actor, {
    label: 'approve',
    from: ['PENDING_MANAGER'],
    apply: async (exec, header) => {
      const stored = await readLines(exec, id);
      const keys = storedLineKeys(stored, header.options.manualLines.map((m) => m.id));
      const raised = stored.flatMap((l, i) => (l.raised && l.amount !== null ? [[keys[i], l.amount] as const] : []));
      const approvedRaises = { ...header.options.approvedRaises, ...Object.fromEntries(raised) };
      return {
        set: `status = 'READY', needs_manager = 0, manager_approved_by = @user_id, manager_approved_at = GETDATE()`,
        options: { ...header.options, approvedRaises, managerNote: null },
      };
    },
    summary: (h) => `Approved raised damage charges on ${h.ref}`,
  });
}

/** Manager: send back to the CCE with a note → DRAFT (the raise still needs approval). */
export function sendBack(pool: Pool, id: string, rowVersion: string, note: string, actor: Actor): Promise<AssessmentView> {
  return transition(pool, id, rowVersion, actor, {
    label: 'send back',
    from: ['PENDING_MANAGER'],
    apply: async (_exec, header) => ({ set: `status = 'DRAFT'`, options: { ...header.options, managerNote: note } }),
    summary: (h) => `Sent ${h.ref} back to the CCE: ${note}`,
  });
}

/**
 * CCE: DRAFT with every line priced, no unapproved raise and every broad mark
 * on a panel → READY. The coarse check prices the version the client saw
 * (the transition re-checks that version under the row lock).
 */
export async function markReady(pool: Pool, id: string, rowVersion: string, actor: Actor): Promise<AssessmentView> {
  await requireSchema(pool);
  const header = await readHeader(readExec(pool), id);
  if (header && header.status === 'DRAFT' && sameVersion(header.rowVersion, rowVersion)) {
    const [inputs, rates, settings] = await Promise.all([
      loadAssessmentInputs(readExec(pool), header.conditionId), loadRates(pool), loadPricingSettings(),
    ]);
    assertCoarseAssigned(price(inputs, header, rates, settings).engine.coarseMarkIds, inputs.marks);
  }
  return transition(pool, id, rowVersion, actor, {
    label: 'mark ready',
    from: ['DRAFT'],
    apply: async (exec, header) => {
      if (header.needsManager) throw new DamageBillingError('BAD_STATUS', 'A raised price is waiting for a manager');
      const lines = await readLines(exec, id);
      if (lines.length === 0) throw new DamageBillingError('BAD_STATUS', 'There is nothing to charge');
      if (lines.some((l) => l.amount === null)) throw new DamageBillingError('PRICE_NEEDED', 'Price or remove every "price needed" line first');
      return { set: `status = 'READY'` };
    },
    summary: (h) => `Marked ${h.ref} ready to sign`,
  });
}

/** CCE: reopen a NO_CHARGE assessment → DRAFT, to add a manual line or a mileage allowance (fix #11). */
export function reopenAssessment(pool: Pool, id: string, rowVersion: string, actor: Actor): Promise<AssessmentView> {
  return transition(pool, id, rowVersion, actor, {
    label: 'reopen',
    from: ['NO_CHARGE'],
    apply: async () => ({ set: `status = 'DRAFT'` }),
    summary: (h) => `Reopened ${h.ref}: status NO_CHARGE → DRAFT`,
  });
}
