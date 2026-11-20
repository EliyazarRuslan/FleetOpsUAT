/**
 * The one server gate on signing a voucher stage (spec 2026-11-16 §3–§4,
 * final review I1/I2/T-a). Runs inside the sign transaction on the voucher row
 * that transaction holds (UPDLOCK, HOLDLOCK), so a PATCH that blanks an answer
 * cannot slip between the check and the write. In order:
 *  (a) required answers of the slot-less sections (`details`) still open —
 *      they lock with the first signature, so a blank there stays blank;
 *  (b) required answers of the slot's own stage;
 *  (c) a stage that captures condition: a saved condition row with an
 *      odometer reading and a fuel level or an EV battery %.
 * Any failure throws {@link StageIncompleteError} (409 STAGE_INCOMPLETE) and
 * the transaction rolls back — nothing is stored.
 *
 * The same readings rule refuses issuing a voucher whose signed stage lacks
 * them ({@link stagesMissingReadings}) — vouchers signed before this gate, or
 * on a phone built without the condition card.
 */
import { getReadPool, sql } from '@/lib/db';
import { completedSignatureSections } from '@/lib/vehicleVouchers/sectionLocks';
import { readingsNeededMessage, stageBlock, stageLabel } from '@/lib/vehicleVouchers/stages';
import type { VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { hasVehicleConditionSchema } from '@/server/vehicleCondition/schema';
import type { Exec } from '@/server/vehicleCondition/txn';

/** A sign refused because the stage is not complete. Routes answer 409 STAGE_INCOMPLETE with `sectionKey`. */
export class StageIncompleteError extends Error {
  readonly sectionKey: string;
  constructor(sectionKey: string, message: string) {
    super(message);
    this.name = 'StageIncompleteError';
    this.sectionKey = sectionKey;
  }
}

/** The readings columns of a stage's condition row. */
export interface ConditionReadingsRow {
  id: string;
  odometer_km: number | null;
  fuel_eighths: number | null;
  battery_pct: number | null;
}

/** The stage's condition row (id + readings), or null when none was saved. */
export async function conditionReadingsOf(exec: Exec, voucherId: number, sectionKey: string): Promise<ConditionReadingsRow | null> {
  const r = await exec()
    .input('voucher_id', sql.Int, voucherId)
    .input('section_key', sql.NVarChar(60), sectionKey)
    .query<ConditionReadingsRow>(
      `SELECT id, odometer_km, fuel_eighths, battery_pct FROM fc_vehicle_conditions WHERE voucher_id = @voucher_id AND section_key = @section_key`,
    );
  return r.recordset[0] ?? null;
}

/** An odometer, and a fuel level (0 = empty counts) or an EV battery %. */
export function hasReadings(row: ConditionReadingsRow | null): boolean {
  if (!row || row.odometer_km == null) return false;
  return row.fuel_eighths != null || row.battery_pct != null;
}

/** (a) + (b): the answers rule shared with the editor ({@link stageBlock}). Throws when one is blank. */
export function assertAnswersComplete(
  template: VoucherTemplate,
  sectionKey: string,
  data: VoucherFormData,
  locked: ReadonlySet<string>,
): void {
  const block = stageBlock(template, sectionKey, data, locked);
  if (block) throw new StageIncompleteError(block.sectionKey, block.message);
}

/** (a) + (b) + (c), on the sign transaction. */
export async function assertStageSignable(
  exec: Exec,
  template: VoucherTemplate,
  voucherId: number,
  sectionKey: string,
  data: VoucherFormData,
  locked: ReadonlySet<string>,
): Promise<void> {
  assertAnswersComplete(template, sectionKey, data, locked);
  const section = template.sections.find((s) => s.key === sectionKey);
  if (!section?.condition) return;
  if (!hasReadings(await conditionReadingsOf(exec, voucherId, sectionKey))) {
    throw new StageIncompleteError(sectionKey, readingsNeededMessage(stageLabel(template, section)));
  }
}

/**
 * Labels of the signed stages that capture condition but have no readings
 * saved — empty when every one has them, or when the condition schema is not
 * there (no stage could have captured any). Read pool; the caller owns the voucher.
 */
export async function stagesMissingReadings(
  template: VoucherTemplate,
  voucherId: number,
  signatures: Parameters<typeof completedSignatureSections>[1],
): Promise<string[]> {
  const signed = new Set(completedSignatureSections(template, signatures));
  const stages = template.sections.filter((s) => s.condition && signed.has(s.key));
  if (stages.length === 0) return [];
  const pool = await getReadPool();
  if (!(await hasVehicleConditionSchema(pool))) return [];
  const exec: Exec = () => pool.request();
  const rows = await Promise.all(stages.map((s) => conditionReadingsOf(exec, voucherId, s.key)));
  return stages.filter((_, i) => !hasReadings(rows[i])).map((s) => stageLabel(template, s));
}
