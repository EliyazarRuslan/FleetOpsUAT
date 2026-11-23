// Read side of the condition store (read pool). Reads no-op (empty / null)
// until the schema exists; access is voucherAccess.ts (owner, or on the voucher's job).
import { getReadPool, sql } from '@/lib/db';
import { rows } from '@/server/vendorPortal/sqlRows';
import { ConditionError, MSG } from './errors';
import { CONDITION_COLUMNS, mapCondition, normalizePlate, readMarks, readVoucherConditions, type ConditionDetailDto, type ConditionDto } from './rows';
import { hasVehicleConditionSchema } from './schema';
import type { Exec } from './txn';
import { callerMayUseVoucher, VOUCHER_ACCESS_COLUMNS, type VoucherAccessRow, type VoucherCaller } from './voucherAccess';

/** How far back a plate's latest locked CHECK_OUT still counts as a baseline. */
export const BASELINE_MAX_AGE_DAYS = 400;

async function readExec(): Promise<Exec | null> {
  const pool = await getReadPool();
  if (!(await hasVehicleConditionSchema(pool))) return null;
  return () => pool.request();
}

/** Mobile: a voucher the caller started or is on the job of (voucherAccess.ts) — anything else is 404. */
export async function getConditionsForVoucher(
  voucherId: number, caller: VoucherCaller,
): Promise<ConditionDetailDto[]> {
  const exec = await readExec();
  if (!exec) return [];
  const owner = rows(await exec().input('id', sql.Int, voucherId).query(
    `SELECT ${VOUCHER_ACCESS_COLUMNS} FROM fc_vehicle_voucher_forms WHERE id = @id`,
  ))[0];
  if (!owner || !(await callerMayUseVoucher(exec, owner as unknown as VoucherAccessRow, caller))) {
    throw new ConditionError('NOT_FOUND', MSG.notFound);
  }
  return readVoucherConditions(exec, voucherId);
}

/** Staff (admin page): no ownership — the route's RBAC gate is the guard. */
export async function getConditionsForVoucherStaff(voucherId: number): Promise<ConditionDetailDto[]> {
  const exec = await readExec();
  if (!exec) return [];
  return readVoucherConditions(exec, voucherId);
}

export interface FindBaselineInput {
  vehicleNumber: string;
  /** Prefer this voucher section's locked condition (rental close ← open). */
  sameVoucher?: { voucherId: number; sectionKey: string };
  /** Only that section: when it is not there (or not signed yet) there is no baseline — no fall back to the plate's last check-out. */
  sameVoucherOnly?: boolean;
}

/**
 * Baseline for a CHECK_IN / CHECKLIST: the same voucher's locked section when
 * given and locked, else the plate's latest locked CHECK_OUT within
 * BASELINE_MAX_AGE_DAYS (seeks IX_vc_vehicle_role, newest locked_at first).
 * RESOLVED marks are not part of a baseline.
 */
export async function findBaseline(input: FindBaselineInput, execArg?: Exec): Promise<ConditionDto | null> {
  const exec = execArg ?? (await readExec());
  if (!exec) return null;
  const plate = normalizePlate(input.vehicleNumber);
  if (!plate) return null;
  const row = (input.sameVoucher ? await sameVoucherRow(exec, input.sameVoucher, plate) : undefined)
    ?? (input.sameVoucherOnly ? undefined : await plateRow(exec, plate));
  if (!row) return null;
  const marks = await readMarks(exec, String(row.id), { excludeResolved: true });
  return mapCondition(row, marks);
}

/**
 * A LOCKED condition by id, as a baseline (RESOLVED marks dropped) — the
 * rental open leg's pre-open baseline (src/server/preopen/baseline.ts). An
 * unlocked or missing condition is no baseline (null).
 */
export async function conditionBaselineById(conditionId: string, execArg?: Exec): Promise<ConditionDto | null> {
  const exec = execArg ?? (await readExec());
  if (!exec) return null;
  const row = rows(await exec().input('id', sql.NVarChar(100), conditionId).query(
    `SELECT ${CONDITION_COLUMNS} FROM fc_vehicle_conditions c
     WHERE c.id = @id AND c.locked_at IS NOT NULL`,
  ))[0];
  if (!row) return null;
  return mapCondition(row, await readMarks(exec, String(row.id), { excludeResolved: true }));
}

/** Same plate required: a SWOP section on the replacement vehicle is never this vehicle's baseline. */
async function sameVoucherRow(exec: Exec, ref: { voucherId: number; sectionKey: string }, plate: string) {
  return rows(await exec()
    .input('voucher_id', sql.Int, ref.voucherId)
    .input('section_key', sql.NVarChar(60), ref.sectionKey)
    .input('vehicle_number', sql.NVarChar(50), plate)
    .query(`SELECT ${CONDITION_COLUMNS} FROM fc_vehicle_conditions c
            WHERE c.voucher_id = @voucher_id AND c.section_key = @section_key
              AND c.vehicle_number = @vehicle_number AND c.locked_at IS NOT NULL`))[0];
}

async function plateRow(exec: Exec, plate: string) {
  return rows(await exec()
    .input('vehicle_number', sql.NVarChar(50), plate)
    .input('max_age_days', sql.Int, BASELINE_MAX_AGE_DAYS)
    .query(`SELECT TOP 1 ${CONDITION_COLUMNS} FROM fc_vehicle_conditions c
            WHERE c.vehicle_number = @vehicle_number AND c.role = 'CHECK_OUT'
              AND c.locked_at IS NOT NULL AND c.locked_at >= DATEADD(DAY, -@max_age_days, GETDATE())
            ORDER BY c.locked_at DESC`))[0];
}

/**
 * Staff only (call behind the vehicle-checks RBAC gate): the stored ORIGINAL
 * (unstamped, full EXIF) url of a condition photo, or null when unknown.
 */
export async function getConditionPhotoOriginalUrl(photoId: string): Promise<string | null> {
  const exec = await readExec();
  if (!exec) return null;
  const r = rows(await exec().input('id', sql.NVarChar(100), photoId).query(
    `SELECT original_url FROM fc_vehicle_condition_photos WHERE id = @id`,
  ))[0];
  return r?.original_url == null ? null : String(r.original_url);
}
