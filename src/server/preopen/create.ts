// ensurePreopenCheck (spec 2026-11-02 §4–§5, plan Task 2.7): a signed
// `pre-open-check` voucher becomes one fc_preopen_checks row plus its derived
// Stage 2 actions. Called on every generate path, including the replayed
// offline generate, so it is idempotent on voucher_id:
//   - replay fast path: a read-pool hit returns EXISTS before deriving or
//     touching the counter lock;
//   - race: the UNIQUE(voucher_id) violation rolls the whole create back (the
//     counter with it, so refs stay gapless), re-reads and returns EXISTS.
//
// Owner decision Q4 (superseding): inside the same create transaction every
// older non-terminal check of the plate (SUBMITTED, IN_PREP, READY_FOR_QC,
// QC_FAILED, and QC_PASSED not yet consumed) is LAPSED with a SUPERSEDED event
// naming the new ref. Their actions are left as they are (the check is
// terminal). A replay never reaches this step, so it never supersedes again.
// "Older" is signing order (submitted_at = the voucher's signed_at), not create
// order: a check created late (a slow or failed-then-replayed generate) for a
// voucher signed BEFORE one of the plate's existing checks is inserted already
// LAPSED, with a SUPERSEDED event naming the newest such check, so the plate
// never ends up with two live checks.
//
// Lock order: counter → check rows (newer probe, new insert, then the superseded ones) →
// action rows → event inserts. No voucher or condition row is read inside the
// transaction; both are read beforehand, without locks.
import { randomUUID } from 'node:crypto';
import { getPool, getReadPool, sql } from '@/lib/db';
import { deriveActions, type DerivedAction, type DeriveMark } from '@/lib/preopen/derive';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { initialStatus } from '@/lib/preopen/lifecycle';
import { PREOPEN_BODYWORK_SECTION, type CheckStatus } from '@/lib/preopen/types';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { isPreopenTemplateId } from '@/lib/vehicleVouchers/catalog';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import { getNumberSetting } from '@/server/appSettings';
import { normalizePlate, type ConditionDetailDto } from '@/server/vehicleCondition/rows';
import { getConditionsForVoucherStaff } from '@/server/vehicleCondition/store.read';
import { getVoucherFormWithOwner } from '@/server/vehicleVoucherForms/store';
import { recordPreopenEvent, type PreopenActor } from './events';
import { allocatePreopenRef } from './refNo';
import { hasPreopenQcSchema } from './schema';
import { inPreopenTransaction, isUniqueViolation, type Exec } from './txn';

export type EnsurePreopenResult =
  | { created: true; checkId: string; ref: string }
  | { created: false; reason: 'EXISTS'; checkId: string }
  | { created: false; reason: 'OFF' | 'NO_SCHEMA' | 'NOT_APPLICABLE' };

interface Voucher {
  form: VehicleVoucherForm;
  createdByMobileUser: string | null;
}

interface CreateInputs {
  voucherId: number;
  conditionId: string | null;
  plate: string;
  submittedBy: string | null;
  submittedByName: string | null;
  submittedAt: Date;
  actions: DerivedAction[];
  actor: PreopenActor;
}

interface SupersededRow {
  id: string;
  from_status: CheckStatus;
}

/** A check of the plate signed after the one being created: the new check is born superseded by it. */
interface NewerCheck {
  id: string;
  ref: string;
}

const NOT_APPLICABLE: EnsurePreopenResult = { created: false, reason: 'NOT_APPLICABLE' };
const FALLBACK_DIAGRAM = 'GENERIC' as const;

/** Statuses a newer check supersedes (owner decision Q4); QC_PASSED only while unconsumed. */
const SUPERSEDABLE = ['SUBMITTED', 'IN_PREP', 'READY_FOR_QC', 'QC_FAILED', 'QC_PASSED'] as const satisfies readonly CheckStatus[];
const SUPERSEDABLE_SQL = SUPERSEDABLE.map((s) => `'${s}'`).join(',');

async function findCheckId(pool: { request: () => sql.Request }, voucherId: number): Promise<string | null> {
  const r = await pool.request()
    .input('voucher_id', sql.Int, voucherId)
    .query<{ id: string }>(`SELECT id FROM fc_preopen_checks WHERE voucher_id = @voucher_id`);
  return r.recordset[0]?.id ?? null;
}

async function loadVoucher(voucherId: number): Promise<Voucher | null> {
  const found = await getVoucherFormWithOwner(voucherId);
  if (!found || !isPreopenTemplateId(found.form.voucherType) || found.form.status !== 'SIGNED') return null;
  return found;
}

const toDeriveMark = (m: ConditionDetailDto['marks'][number]): DeriveMark => ({
  id: m.id, view: m.view, zone: m.zone, damageType: m.damageType, status: m.status,
});

async function loadInputs({ form, createdByMobileUser }: Voucher): Promise<CreateInputs> {
  const [conditions, tyreMaxAgeYears, treadReplaceMm] = await Promise.all([
    getConditionsForVoucherStaff(form.id),
    getNumberSetting('preopen.tyre_max_age_years'),
    getNumberSetting('preopen.tread_replace_mm'),
  ]);
  const condition = conditions.find((c) => c.sectionKey === PREOPEN_BODYWORK_SECTION) ?? null;
  const submittedAt = form.signedAt ? new Date(form.signedAt) : new Date();
  const actions = deriveActions({
    formData: form.formData,
    diagramType: condition?.diagramType ?? FALLBACK_DIAGRAM,
    marks: (condition?.marks ?? []).map(toDeriveMark),
    now: submittedAt,
    settings: { tyreMaxAgeYears, treadReplaceMm },
  });
  return {
    voucherId: form.id,
    conditionId: condition?.id ?? null,
    plate: normalizePlate(normalizeVehiclePlate(condition?.vehicleNumber || form.vehicleNumber || '')),
    submittedBy: createdByMobileUser,
    submittedByName: form.createdByName,
    submittedAt,
    actions,
    actor: { mobileUserId: createdByMobileUser },
  };
}

/** The plate's newest check signed after `submittedAt` (any status), locked; null when this check is the newest. */
async function findNewer(exec: Exec, input: CreateInputs): Promise<NewerCheck | null> {
  const r = await exec()
    .input('plate', sql.NVarChar(50), input.plate)
    .input('submitted_at', sql.DateTime2, input.submittedAt)
    .query<NewerCheck>(`
      SELECT TOP 1 c.id, c.ref FROM fc_preopen_checks c WITH (UPDLOCK, HOLDLOCK)
      WHERE c.vehicle_number = @plate AND c.submitted_at > @submitted_at
      ORDER BY c.submitted_at DESC, c.created_at DESC`);
  return r.recordset[0] ?? null;
}

async function insertCheck(exec: Exec, checkId: string, ref: string, status: CheckStatus, input: CreateInputs): Promise<void> {
  await exec()
    .input('id', sql.NVarChar(100), checkId)
    .input('ref', sql.NVarChar(20), ref)
    .input('voucher_id', sql.Int, input.voucherId)
    .input('condition_id', sql.NVarChar(100), input.conditionId)
    .input('vehicle_number', sql.NVarChar(50), input.plate)
    .input('status', sql.VarChar(16), status)
    .input('submitted_by', sql.NVarChar(100), input.submittedBy)
    .input('submitted_by_name', sql.NVarChar(200), input.submittedByName?.slice(0, 200) ?? null)
    .input('submitted_at', sql.DateTime2, input.submittedAt)
    .query(`
      INSERT INTO fc_preopen_checks (id, ref, voucher_id, condition_id, vehicle_number, status, submitted_by, submitted_by_name, submitted_at, lapsed_at)
      VALUES (@id, @ref, @voucher_id, @condition_id, @vehicle_number, @status, @submitted_by, @submitted_by_name, @submitted_at,
              CASE WHEN @status = 'LAPSED' THEN GETDATE() END)`);
}

async function insertAction(exec: Exec, checkId: string, action: DerivedAction): Promise<void> {
  await exec()
    .input('id', sql.NVarChar(100), randomUUID())
    .input('check_id', sql.NVarChar(100), checkId)
    .input('source', sql.VarChar(10), 'DERIVED')
    .input('category', sql.VarChar(16), action.category)
    .input('label', sql.NVarChar(300), action.label)
    .input('field_ref', sql.NVarChar(120), action.fieldRef)
    .input('mark_ids', sql.NVarChar(sql.MAX), JSON.stringify(action.markIds))
    .input('sort', sql.Int, action.sort)
    .query(`
      INSERT INTO fc_preopen_actions (id, check_id, source, category, label, field_ref, mark_ids, sort)
      VALUES (@id, @check_id, @source, @category, @label, @field_ref, @mark_ids, @sort)`);
}

/** One request at a time on the transaction (never Promise.all). */
async function insertActions(exec: Exec, checkId: string, actions: readonly DerivedAction[]): Promise<void> {
  await actions.reduce<Promise<void>>((prev, a) => prev.then(() => insertAction(exec, checkId, a)), Promise.resolve());
}

/** Owner decision Q4: lapse the plate's older live checks; returns what was lapsed. */
async function supersedeOlder(exec: Exec, checkId: string, input: CreateInputs): Promise<SupersededRow[]> {
  const r = await exec()
    .input('plate', sql.NVarChar(50), input.plate)
    .input('check_id', sql.NVarChar(100), checkId)
    .input('submitted_at', sql.DateTime2, input.submittedAt)
    .query<SupersededRow>(`
      UPDATE c SET status = 'LAPSED', lapsed_at = GETDATE(), updated_at = GETDATE()
      OUTPUT inserted.id, deleted.status AS from_status
      FROM fc_preopen_checks c WITH (UPDLOCK, HOLDLOCK)
      WHERE c.vehicle_number = @plate AND c.id <> @check_id AND c.submitted_at <= @submitted_at
        AND c.status IN (${SUPERSEDABLE_SQL})
        AND c.consumed_at IS NULL AND c.lapsed_at IS NULL`);
  return r.recordset ?? [];
}

interface Created {
  checkId: string;
  ref: string;
  /** Set when the new check was born superseded by a check signed after it. */
  newer: NewerCheck | null;
}

async function recordEvents(exec: Exec, created: Created, superseded: readonly SupersededRow[], input: CreateInputs): Promise<void> {
  const { checkId, ref, newer } = created;
  await recordPreopenEvent(exec, { checkId, plate: input.plate, kind: 'CREATED', to: ref }, input.actor);
  if (newer) {
    await recordPreopenEvent(exec, {
      checkId, plate: input.plate, kind: 'SUPERSEDED', from: initialStatus(input.actions.length), to: 'LAPSED', note: `Superseded by ${newer.ref}`,
    }, input.actor);
  }
  await superseded.reduce<Promise<void>>(
    (prev, old) => prev.then(() => recordPreopenEvent(exec, {
      checkId: old.id, plate: input.plate, kind: 'SUPERSEDED', from: old.from_status, to: 'LAPSED', note: `Superseded by ${ref}`,
    }, input.actor)),
    Promise.resolve(),
  );
}

async function createCheck(exec: Exec, input: CreateInputs): Promise<EnsurePreopenResult> {
  const ref = await allocatePreopenRef(exec);
  const checkId = randomUUID();
  const newer = await findNewer(exec, input);
  await insertCheck(exec, checkId, ref, newer ? 'LAPSED' : initialStatus(input.actions.length), input);
  const superseded = await supersedeOlder(exec, checkId, input);
  await insertActions(exec, checkId, input.actions);
  await recordEvents(exec, { checkId, ref, newer }, superseded, input);
  return { created: true, checkId, ref };
}

/** Create in one transaction; a lost race on voucher_id answers EXISTS with the winner. */
async function createOrFindWinner(input: CreateInputs): Promise<EnsurePreopenResult> {
  try {
    return await inPreopenTransaction((exec) => createCheck(exec, input), 'create');
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const checkId = await findCheckId(await getPool(), input.voucherId);
    if (!checkId) throw error;
    return { created: false, reason: 'EXISTS', checkId };
  }
}

/** Create the pre-open check and its derived actions for a signed pre-open voucher (idempotent). */
export async function ensurePreopenCheck(voucherId: number): Promise<EnsurePreopenResult> {
  if (!preopenQcEnabled()) return { created: false, reason: 'OFF' };
  const readPool = await getReadPool();
  if (!(await hasPreopenQcSchema(readPool))) return { created: false, reason: 'NO_SCHEMA' };
  const voucher = await loadVoucher(voucherId);
  if (!voucher) return NOT_APPLICABLE;
  const existing = await findCheckId(readPool, voucherId);
  if (existing) return { created: false, reason: 'EXISTS', checkId: existing };
  const input = await loadInputs(voucher);
  if (!input.plate) {
    console.error('[preopen] ensurePreopenCheck: signed pre-open voucher has no plate', voucherId);
    return NOT_APPLICABLE;
  }
  return createOrFindWinner(input);
}
