// Baseline carry-over for check-in conditions (spec §6.2).
//
// Invariant enforced server-side: a CHECK_IN condition with a baseline
// accounts for EVERY non-resolved baseline mark — each one is cited by a mark
// of the check-in (baseline_mark_id), as "Already there" (PRE_EXISTING) or
// "Repaired" (RESOLVED). A cited-by-nobody baseline mark is added as
// PRE_EXISTING under a DETERMINISTIC id (carriedMarkId), so repeated saves
// converge on the same rows instead of churning ids.
//
// Why server-side: the voucher editor mounts the next leg's card while the
// first leg is still open. Its starting marks are computed then (no baseline
// yet → none), and it autosaves that empty state either before the first
// leg locks or right after — either way the check-in was stored without the
// check-out's damage and the editor, which prefers a saved condition, never
// showed it. Two hooks close both orders:
//  - upsertCondition (store.write.ts) applies the invariant on every save;
//  - carryIntoCheckIn runs when a leg locks (addSignature tx), for a check-in
//    that was saved before its baseline existed.
// Lock order is unchanged: voucher row → condition row → marks.
import { createHash } from 'node:crypto';
import { sql } from '@/lib/db';
import type { MarkInput } from '@/lib/vehicleCondition/schemas';
import { rows } from '@/server/vendorPortal/sqlRows';
import { readMarks, type ConditionMarkDto } from './rows';
import type { Exec } from './txn';

/** Stable RFC 4122 v4-shaped id for the carried copy of `baselineMarkId` in `conditionId`. */
export function carriedMarkId(conditionId: string, baselineMarkId: string): string {
  const h = createHash('sha256').update(`carry:${conditionId}:${baselineMarkId}`).digest('hex');
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Baseline marks nobody in `marks` cites, as PRE_EXISTING mark inputs for `conditionId`. */
export function missingBaselineMarks(
  conditionId: string,
  marks: ReadonlyArray<Pick<MarkInput, 'baselineMarkId'>>,
  baselineMarks: readonly ConditionMarkDto[],
): MarkInput[] {
  const cited = new Set(marks.flatMap((m) => (m.baselineMarkId ? [m.baselineMarkId] : [])));
  return baselineMarks
    .filter((b) => b.status !== 'RESOLVED' && !cited.has(b.id))
    .map((b) => ({
      id: carriedMarkId(conditionId, b.id), view: b.view, x: b.x, y: b.y, damageType: b.damageType,
      severity: b.severity, note: b.note, status: 'PRE_EXISTING' as const, baselineMarkId: b.id,
    }));
}

/** The baseline's non-resolved marks (locked rows are immutable — a plain IX_vcm_condition read). */
export function baselineMarksOf(exec: Exec, baselineConditionId: string): Promise<ConditionMarkDto[]> {
  return readMarks(exec, baselineConditionId, { excludeResolved: true });
}

/**
 * When `fromSection` locks: if the same voucher's `toSection` check-in already
 * exists (unlocked, same plate), set its baseline and add the baseline marks
 * it does not cite yet. Runs on the sign's transaction after lockSection.
 * Returns the number of marks added.
 */
export async function carryIntoCheckIn(
  exec: Exec, voucherId: number, toSection: string, fromSection: string,
  insertMark: (exec: Exec, conditionId: string, mark: MarkInput, zone: string | null) => Promise<void>,
): Promise<number> {
  const sectionRow = (key: string, lock: boolean) => exec()
    .input('voucher_id', sql.Int, voucherId)
    .input('section_key', sql.NVarChar(60), key)
    .query(`SELECT id, vehicle_number, locked_at, baseline_condition_id FROM fc_vehicle_conditions ${lock ? 'WITH (UPDLOCK, HOLDLOCK)' : ''}
            WHERE voucher_id = @voucher_id AND section_key = @section_key`);
  const base = rows(await sectionRow(fromSection, false))[0];
  if (!base || base.locked_at == null) return 0;
  const cur = rows(await sectionRow(toSection, true))[0];
  if (!cur || cur.locked_at != null || String(cur.vehicle_number) !== String(base.vehicle_number)) return 0;
  if (cur.baseline_condition_id != null && String(cur.baseline_condition_id) !== String(base.id)) return 0;

  const curId = String(cur.id);
  const existing = await readMarks(exec, curId, { excludeResolved: false });
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- both reads run on the sign's mssql transaction connection, which serializes requests; parallel awaits on one tx error out
  const baseMarks = await baselineMarksOf(exec, String(base.id));
  const missing = missingBaselineMarks(curId, existing, baseMarks);
  const zones = new Map(baseMarks.map((m) => [m.id, m.zone]));
  // react-doctor-disable-next-line react-doctor/async-await-in-loop -- inserts share the sign's mssql transaction connection (serialized); parallel awaits on one tx error out
  for (const mark of missing) await insertMark(exec, curId, mark, zones.get(mark.baselineMarkId!) ?? null);
  if (cur.baseline_condition_id == null) {
    await exec().input('id', sql.NVarChar(100), curId).input('base', sql.NVarChar(100), String(base.id)).query(
      `UPDATE fc_vehicle_conditions SET baseline_condition_id = @base, updated_at = GETDATE() WHERE id = @id`,
    );
  }
  return missing.length;
}
