// Write side of the condition store: upsertCondition (one write-pool tx) and
// lockSection (runs on the caller's tx — addSignature, Task 1.7).
//
// Global lock order (every writer): voucher row (UPDLOCK, HOLDLOCK) →
// condition row (UPDLOCK, HOLDLOCK) → photos → marks. Each locking statement
// seeks an index (PK / UX_vc_voucher_section); inConditionTransaction sets a
// session LOCK_TIMEOUT for the whole tx, so contention fails fast as 1222 →
// ConditionError BUSY (503, retryable).
//
// Marks are upserted by id, never delete-all + reinsert:
// fc_vehicle_condition_photos.mark_id is a NO ACTION FK. A mark dropped from
// the payload is deleted together with its photo ROWS (photos first, FK
// order); the stamped files stay in storage for audit.
import { getPool, sql } from '@/lib/db';
import { conditionCleanlinessFrom } from '@/lib/damageBilling/cleanliness';
import { damageBillingEnabled } from '@/lib/damageBilling/flag';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import type { ConditionInput, MarkInput } from '@/lib/vehicleCondition/schemas';
import type { DiagramType, SectionConditionSpec } from '@/lib/vehicleCondition/types';
import type { VoucherFormData } from '@/lib/vehicleVouchers/types';
import { carryBaselineMark, repairedPreopenMarkIdsForCarry } from '@/server/preopen/baseline';
import { rows } from '@/server/vendorPortal/sqlRows';
import { auditCondition } from './audit';
import { ConditionError, MSG } from './errors';
import { normalizePlate, readConditionDetail, type ConditionDetailDto } from './rows';
import { hasVehicleConditionSchema } from './schema';
import { baselineMarksOf, carryIntoCheckIn, missingBaselineMarks } from './store.carry';
import { inConditionTransaction, isUniqueViolation, txExec, type Exec } from './txn';
import { callerMayUseVoucher, VOUCHER_ACCESS_COLUMNS, type VoucherAccessRow, type VoucherCaller } from './voucherAccess';

export interface ConditionCaller extends VoucherCaller {
  name: string;
}

export interface UpsertConditionContext {
  /** The section's template condition hook, resolved by the caller (conditionSpecFor). */
  sectionCondition: SectionConditionSpec | null;
  vehicleNumber: string;
  diagramType: DiagramType;
  chassisNo?: string | null;
  agreementNo?: string | null;
  jobId?: string | null;
  visitSeq?: number | null;
  baselineConditionId?: string | null;
  /** Zone label for a mark (diagram registry); null when not resolvable. */
  zoneOf?: (mark: MarkInput) => string | null;
}

/** section_locks JSON (sectionKey → lockedAt). Bad JSON is logged and read as no locks. */
export function parseSectionLocks(raw: unknown): Record<string, string> {
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v)]));
  } catch (error) {
    console.error('[vehicle-condition] unreadable section_locks JSON:', error);
    return {};
  }
}

export async function upsertCondition(
  caller: ConditionCaller,
  voucherId: number,
  sectionKey: string,
  payload: ConditionInput,
  ctx: UpsertConditionContext,
): Promise<ConditionDetailDto> {
  const spec = ctx.sectionCondition;
  if (!spec) throw new ConditionError('NO_CONDITION', MSG.noCondition);
  if (!(await hasVehicleConditionSchema(await getPool()))) throw new ConditionError('SCHEMA', MSG.schema);
  const repaired = await repairedBaselineMarkIds(spec, ctx);

  const { dto, created } = await inConditionTransaction(async (tx) => {
    const exec = txExec(tx);
    const formData = await lockOwnedDraftVoucher(exec, voucherId, caller, sectionKey);
    const cleanliness = cleanlinessFor(payload, formData, sectionKey);
    const existing = await lockConditionRow(exec, voucherId, sectionKey);
    if (existing) {
      if (existing.id !== payload.id) {
        throw new ConditionError('ID_CONFLICT', MSG.idConflict, { existingId: existing.id });
      }
      if (existing.locked) throw new ConditionError('SECTION_LOCKED', MSG.locked);
    }
    const rowCtx = withStoredOpenLegBaseline(ctx, spec, payload, existing);
    const w: RowWrite = { caller, voucherId, sectionKey, payload, ctx: rowCtx, spec, cleanliness, repaired };
    await assertBaselineRefs(exec, payload, rowCtx);
    if (existing) {
      await writeConditionRow(exec, 'UPDATE', w);
    } else {
      await assertConditionIdFree(exec, payload.id);
      await writeConditionRow(exec, 'INSERT', w);
    }
    await syncMarks(exec, payload.id, await withCarriedBaseline(exec, w), ctx.zoneOf);
    const out = await readConditionDetail(exec, payload.id);
    if (!out) throw new Error(`condition ${payload.id} vanished inside its own transaction`);
    return { dto: out, created: !existing };
  }, 'upsert');
  if (created) auditCondition('CONDITION_CREATE', caller, { conditionId: dto.id, voucherId, sectionKey });
  return dto;
}

/**
 * Kill-switch safety for the rental open leg (a CHECK_OUT). Its only possible
 * stored baseline is the pre-open one (Task 4.14); with PREOPEN_QC_ENABLED
 * turned off mid-draft — or the pre-open schema gone — the route resolves no
 * baseline, yet the phone keeps sending the carried marks' baselineMarkId on
 * every autosave, which assertBaselineRefs would reject (400) for good. So
 * when no baseline was resolved but the payload cites baseline marks, the
 * row's stored baseline is kept (open question 9 stability) and validated as
 * usual. This changes only a save that was otherwise a certain 400: a
 * CHECK_OUT row stores no baseline unless pre-open set one, and CHECK_IN is
 * untouched. No extra read (the locked row already carries the column).
 */
function withStoredOpenLegBaseline(
  ctx: UpsertConditionContext, spec: SectionConditionSpec, payload: ConditionInput, existing: LockedRow | null,
): UpsertConditionContext {
  if (ctx.baselineConditionId || spec.role !== 'CHECK_OUT' || !existing?.baselineConditionId) return ctx;
  if (!payload.marks.some((m) => m.baselineMarkId)) return ctx;
  return { ...ctx, baselineConditionId: existing.baselineConditionId };
}

/**
 * The baseline a client cites must be a LOCKED condition of the same
 * (normalised) plate, and every cited baselineMarkId must be one of its marks.
 * Locked rows are immutable, so plain PK / IX_vcm_condition reads suffice.
 */
async function assertBaselineRefs(exec: Exec, payload: ConditionInput, ctx: UpsertConditionContext): Promise<void> {
  const baselineId = ctx.baselineConditionId ?? null;
  const cited = [...new Set(payload.marks.flatMap((m) => (m.baselineMarkId ? [m.baselineMarkId] : [])))];
  if (!baselineId) {
    if (cited.length > 0) throw new ConditionError('INVALID', MSG.badBaseline);
    return;
  }
  const b = rows(await exec().input('id', sql.NVarChar(100), baselineId).query(
    `SELECT id, vehicle_number, locked_at FROM fc_vehicle_conditions WHERE id = @id`,
  ))[0];
  const samePlate = b && String(b.vehicle_number) === normalizePlate(ctx.vehicleNumber);
  if (!b || b.locked_at == null || !samePlate || String(b.id) === payload.id) {
    throw new ConditionError('INVALID', MSG.badBaseline);
  }
  if (cited.length === 0) return;
  const req = exec().input('condition_id', sql.NVarChar(100), baselineId);
  cited.forEach((id, i) => req.input(`b${i}`, sql.NVarChar(100), id));
  const found = rows(await req.query(
    `SELECT id FROM fc_vehicle_condition_marks
     WHERE condition_id = @condition_id AND id IN (${cited.map((_, i) => `@b${i}`).join(', ')})`,
  ));
  if (found.length !== cited.length) throw new ConditionError('INVALID', MSG.badBaseline);
}

const NONE: ReadonlySet<string> = new Set();

/**
 * Which legs carry their baseline's marks: every CHECK_IN (spec §6.2), and —
 * pre-open on — a CHECK_OUT, whose only baseline is the rental open leg's
 * QC-passed pre-open (api.ts baselineFor, Task 4.14). Flag off: CHECK_IN only.
 * A leg whose template names a section to carry (`carryFrom` — exchange: the
 * customer's car going back out) always carries, whatever the flag.
 */
const carriesBaseline = (spec: SectionConditionSpec): boolean =>
  spec.role === 'CHECK_IN' || spec.carryFrom != null || (spec.role === 'CHECK_OUT' && preopenQcEnabled());

/**
 * Pre-open baseline marks repaired in prep (owner decision Q11), read before
 * the condition tx. Empty — and no read — for anything but a CHECK_OUT
 * carrying a baseline with the pre-open flag on.
 */
async function repairedBaselineMarkIds(spec: SectionConditionSpec, ctx: UpsertConditionContext): Promise<ReadonlySet<string>> {
  const baselineId = ctx.baselineConditionId ?? null;
  // A `carryFrom` baseline is an ordinary section of this voucher, never a pre-open check.
  if (spec.role !== 'CHECK_OUT' || spec.carryFrom != null || !baselineId || !carriesBaseline(spec)) return NONE;
  return repairedPreopenMarkIdsForCarry(baselineId);
}

/**
 * A carrying leg with a baseline: the payload's marks plus every baseline mark
 * it does not cite, as PRE_EXISTING (store.carry.ts — a stale editor card that
 * started before the baseline existed must not drop the earlier damage). The
 * open leg skips pre-open marks repaired in prep (carryBaselineMark).
 */
async function withCarriedBaseline(exec: Exec, w: RowWrite): Promise<MarkInput[]> {
  const baselineId = w.ctx.baselineConditionId ?? null;
  if (!carriesBaseline(w.spec) || !baselineId) return w.payload.marks;
  const baseline = (await baselineMarksOf(exec, baselineId)).filter((mk) => carryBaselineMark(mk, w.repaired));
  return [...w.payload.marks, ...missingBaselineMarks(w.payload.id, w.payload.marks, baseline)];
}

/** Step 1 of the lock order. Foreign / missing → 404 (no existence leak). Returns the raw form_data. */
async function lockOwnedDraftVoucher(exec: Exec, voucherId: number, caller: VoucherCaller, sectionKey: string): Promise<unknown> {
  const v = rows(await exec().input('voucher_id', sql.Int, voucherId).query(
    `SELECT id, status, ${VOUCHER_ACCESS_COLUMNS}, section_locks, form_data
     FROM fc_vehicle_voucher_forms WITH (UPDLOCK, HOLDLOCK) WHERE id = @voucher_id`,
  ))[0];
  if (!v || !(await callerMayUseVoucher(exec, v as unknown as VoucherAccessRow, caller))) throw new ConditionError('NOT_FOUND', MSG.notFound);
  if (v.status !== 'DRAFT') throw new ConditionError('NOT_DRAFT', MSG.notDraft);
  if (Object.hasOwn(parseSectionLocks(v.section_locks), sectionKey)) throw new ConditionError('SECTION_LOCKED', MSG.locked);
  return v.form_data;
}

/**
 * The row's cleanliness: the payload's when it sends one; else, with damage
 * billing on, the voucher's own YES / NO answer for this section (the phone
 * never sends cleanliness, so an autosave must not wipe the write-through —
 * cleanlinessThrough.ts); else NULL (unchanged behaviour).
 */
function cleanlinessFor(payload: ConditionInput, rawFormData: unknown, sectionKey: string): string | null {
  if (payload.cleanliness !== undefined) return payload.cleanliness;
  if (!damageBillingEnabled()) return null;
  try {
    const data: unknown = typeof rawFormData === 'string' ? JSON.parse(rawFormData) : null;
    return data && typeof data === 'object' ? conditionCleanlinessFrom(data as VoucherFormData, sectionKey) : null;
  } catch (error) {
    console.error('[vehicle-condition] voucher form_data unreadable for cleanliness', error);
    return null;
  }
}

/** Step 2: the (voucher, section) row — seeks UX_vc_voucher_section; HOLDLOCK covers the empty key too. */
interface LockedRow {
  id: string;
  locked: boolean;
  baselineConditionId: string | null;
}

async function lockConditionRow(exec: Exec, voucherId: number, sectionKey: string): Promise<LockedRow | null> {
  const r = rows(await exec()
    .input('voucher_id', sql.Int, voucherId)
    .input('section_key', sql.NVarChar(60), sectionKey)
    .query(`SELECT id, locked_at, baseline_condition_id FROM fc_vehicle_conditions WITH (UPDLOCK, HOLDLOCK)
      WHERE voucher_id = @voucher_id AND section_key = @section_key`))[0];
  if (!r) return null;
  const baselineConditionId = r.baseline_condition_id == null ? null : String(r.baseline_condition_id);
  return { id: String(r.id), locked: r.locked_at != null, baselineConditionId };
}

/** A client id already used by another voucher/section is a conflict (PK insert is the backstop). */
async function assertConditionIdFree(exec: Exec, id: string): Promise<void> {
  const r = rows(await exec().input('id', sql.NVarChar(100), id).query(
    `SELECT id FROM fc_vehicle_conditions WHERE id = @id`,
  ));
  if (r.length > 0) throw new ConditionError('ID_CONFLICT', MSG.idConflict);
}

interface RowWrite {
  caller: ConditionCaller;
  voucherId: number;
  sectionKey: string;
  payload: ConditionInput;
  ctx: UpsertConditionContext;
  spec: SectionConditionSpec;
  cleanliness: string | null;
  /** Baseline mark ids not to carry (pre-open marks repaired in prep); empty otherwise. */
  repaired: ReadonlySet<string>;
}

function bindCondition(exec: Exec, w: RowWrite): sql.Request {
  const { payload: p, ctx } = w;
  return exec()
    .input('id', sql.NVarChar(100), p.id)
    .input('voucher_id', sql.Int, w.voucherId)
    .input('section_key', sql.NVarChar(60), w.sectionKey)
    .input('role', sql.VarChar(16), w.spec.role)
    .input('vehicle_number', sql.NVarChar(50), normalizePlate(ctx.vehicleNumber))
    .input('chassis_no', sql.NVarChar(50), ctx.chassisNo ?? null)
    .input('agreement_no', sql.NVarChar(50), ctx.agreementNo ?? null)
    .input('job_id', sql.NVarChar(100), ctx.jobId ?? null)
    .input('visit_seq', sql.Int, ctx.visitSeq ?? null)
    .input('diagram_type', sql.VarChar(16), ctx.diagramType)
    .input('odometer_km', sql.Int, p.odometerKm)
    .input('energy', sql.VarChar(8), p.energy)
    .input('fuel_eighths', sql.TinyInt, p.fuelEighths)
    .input('battery_pct', sql.TinyInt, p.batteryPct)
    .input('cleanliness', sql.VarChar(16), w.cleanliness)
    .input('remarks', sql.NVarChar(1000), p.remarks)
    .input('gps_lat', sql.Decimal(9, 6), p.gps.lat ?? null)
    .input('gps_lng', sql.Decimal(9, 6), p.gps.lng ?? null)
    .input('gps_accuracy_m', sql.Int, p.gps.accuracyM ?? null)
    .input('gps_status', sql.VarChar(16), p.gps.status)
    .input('inspector_id', sql.NVarChar(100), w.caller.mobileUserId)
    .input('inspector_name', sql.NVarChar(200), w.caller.name)
    .input('captured_at', sql.DateTime2, new Date(p.capturedAt))
    .input('baseline_condition_id', sql.NVarChar(100), ctx.baselineConditionId ?? null);
}

const UPDATE_CONDITION = `
  UPDATE fc_vehicle_conditions SET
    role = @role, vehicle_number = @vehicle_number, chassis_no = @chassis_no, agreement_no = @agreement_no,
    job_id = @job_id, visit_seq = @visit_seq, diagram_type = @diagram_type, odometer_km = @odometer_km,
    energy = @energy, fuel_eighths = @fuel_eighths, battery_pct = @battery_pct, cleanliness = @cleanliness,
    remarks = @remarks, gps_lat = @gps_lat, gps_lng = @gps_lng, gps_accuracy_m = @gps_accuracy_m,
    gps_status = @gps_status, inspector_mobile_user_id = @inspector_id, inspector_name = @inspector_name,
    captured_at = @captured_at, baseline_condition_id = @baseline_condition_id, updated_at = GETDATE()
  WHERE id = @id AND voucher_id = @voucher_id AND locked_at IS NULL`;

const INSERT_CONDITION = `
  INSERT INTO fc_vehicle_conditions
    (id, voucher_id, section_key, role, vehicle_number, chassis_no, agreement_no, job_id, visit_seq,
     diagram_type, odometer_km, energy, fuel_eighths, battery_pct, cleanliness, remarks, gps_lat, gps_lng,
     gps_accuracy_m, gps_status, inspector_mobile_user_id, inspector_name, captured_at, baseline_condition_id)
  VALUES
    (@id, @voucher_id, @section_key, @role, @vehicle_number, @chassis_no, @agreement_no, @job_id, @visit_seq,
     @diagram_type, @odometer_km, @energy, @fuel_eighths, @battery_pct, @cleanliness, @remarks, @gps_lat, @gps_lng,
     @gps_accuracy_m, @gps_status, @inspector_id, @inspector_name, @captured_at, @baseline_condition_id)`;

async function writeConditionRow(exec: Exec, mode: 'INSERT' | 'UPDATE', w: RowWrite): Promise<void> {
  try {
    await bindCondition(exec, w).query(mode === 'INSERT' ? INSERT_CONDITION : UPDATE_CONDITION);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // UX_vc_voucher_section lost a race (or the PK clashed): hand back the section's row id, if any.
    const winner = rows(await exec()
      .input('voucher_id', sql.Int, w.voucherId)
      .input('section_key', sql.NVarChar(60), w.sectionKey)
      .query(`SELECT id FROM fc_vehicle_conditions WHERE voucher_id = @voucher_id AND section_key = @section_key`))[0];
    const existingId = winner && String(winner.id) !== w.payload.id ? String(winner.id) : undefined;
    throw new ConditionError('ID_CONFLICT', MSG.idConflict, existingId ? { existingId } : {});
  }
}

/** `AND <col> NOT IN (@k0, …)` with bound params; '' when nothing is kept. */
function notInKept(req: sql.Request, column: string, ids: readonly string[]): string {
  if (ids.length === 0) return '';
  ids.forEach((id, i) => req.input(`k${i}`, sql.NVarChar(100), id));
  return `AND ${column} NOT IN (${ids.map((_, i) => `@k${i}`).join(', ')})`;
}

async function syncMarks(exec: Exec, conditionId: string, marks: readonly MarkInput[], zoneOf?: (m: MarkInput) => string | null) {
  const keep = marks.map((m) => m.id);
  // FK order: photo rows of dropped marks first, then the marks (seek IX_vcm_condition / IX_vcp_mark).
  const delPhotos = exec().input('condition_id', sql.NVarChar(100), conditionId);
  await delPhotos.query(`
    DELETE FROM fc_vehicle_condition_photos
    WHERE mark_id IN (SELECT m.id FROM fc_vehicle_condition_marks m
                      WHERE m.condition_id = @condition_id ${notInKept(delPhotos, 'm.id', keep)})`);
  const delMarks = exec().input('condition_id', sql.NVarChar(100), conditionId);
  await delMarks.query(`
    DELETE FROM fc_vehicle_condition_marks
    WHERE condition_id = @condition_id ${notInKept(delMarks, 'id', keep)}`);
  for (const mark of marks) await upsertMark(exec, conditionId, mark, zoneOf?.(mark) ?? null);
}

function bindMark(exec: Exec, conditionId: string, m: MarkInput, zone: string | null): sql.Request {
  return exec()
    .input('id', sql.NVarChar(100), m.id)
    .input('condition_id', sql.NVarChar(100), conditionId)
    .input('view', sql.VarChar(16), m.view)
    .input('x', sql.Decimal(6, 4), m.x)
    .input('y', sql.Decimal(6, 4), m.y)
    .input('zone', sql.NVarChar(40), zone)
    .input('damage_type', sql.VarChar(16), m.damageType)
    .input('severity', sql.VarChar(8), m.severity)
    .input('note', sql.NVarChar(300), m.note)
    .input('status', sql.VarChar(16), m.status)
    .input('baseline_mark_id', sql.NVarChar(100), m.baselineMarkId ?? null);
}

/** UPDATE scoped to this condition; 0 rows → INSERT; PK clash = the id lives under another condition. */
async function upsertMark(exec: Exec, conditionId: string, m: MarkInput, zone: string | null): Promise<void> {
  const updated = await bindMark(exec, conditionId, m, zone).query(`
    UPDATE fc_vehicle_condition_marks SET
      [view] = @view, x = @x, y = @y, zone = @zone, damage_type = @damage_type, severity = @severity,
      note = @note, status = @status, baseline_mark_id = @baseline_mark_id
    WHERE id = @id AND condition_id = @condition_id`);
  if ((updated.rowsAffected?.[0] ?? 0) > 0) return;
  try {
    await bindMark(exec, conditionId, m, zone).query(`
      INSERT INTO fc_vehicle_condition_marks
        (id, condition_id, [view], x, y, zone, damage_type, severity, note, status, baseline_mark_id)
      VALUES (@id, @condition_id, @view, @x, @y, @zone, @damage_type, @severity, @note, @status, @baseline_mark_id)`);
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConditionError('ID_CONFLICT', MSG.idConflict);
    throw error;
  }
}

/**
 * Lock a section's condition (Task 1.7, inside addSignature's tx, after the
 * voucher row lock — same global order). No-op when the section has no
 * condition row or the tables do not exist yet (guarded in-batch).
 * Returns true when a row was locked by this call — the caller then fires
 * auditCondition('CONDITION_LOCK', …) after its commit.
 */
export async function lockSection(request: sql.Request, voucherId: number, sectionKey: string): Promise<boolean> {
  const r = await request
    .input('voucher_id', sql.Int, voucherId)
    .input('section_key', sql.NVarChar(60), sectionKey)
    .query(`
      IF OBJECT_ID('fc_vehicle_conditions') IS NOT NULL
        UPDATE fc_vehicle_conditions SET locked_at = GETDATE(), updated_at = GETDATE()
        WHERE voucher_id = @voucher_id AND section_key = @section_key AND locked_at IS NULL`);
  return (r.rowsAffected ?? []).some((n) => n > 0);
}

/**
 * When a leg locks (inside addSignature's tx, after lockSection — same global
 * order), bring the leg that names it as `baselineFrom` up to the baseline
 * invariant (store.carry.ts). No-op when that check-in does not exist yet.
 */
export function carryBaselineMarks(exec: Exec, voucherId: number, toSection: string, fromSection: string): Promise<number> {
  return carryIntoCheckIn(exec, voucherId, toSection, fromSection, upsertMark);
}
