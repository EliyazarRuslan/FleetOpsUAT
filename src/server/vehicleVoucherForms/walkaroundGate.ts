/**
 * Damage billing (spec 2026-10-26 §4): the close-rental check-in leg may not
 * be signed until every walk-around angle has a WALKAROUND photo on that
 * leg's condition (every other leg is offered the set, never held by it).
 * Pre-open QC (spec 2026-11-02 §3) holds its bodywork CHECKLIST the same way
 * (`walkaround: 'REQUIRED'` on the template section). Runs inside the sign
 * transaction after the voucher row lock (the photo link path takes the same
 * voucher lock first, so a photo landing concurrently is either seen or
 * blocked behind the sign).
 *
 * Off unless VEHICLE_CONDITION_ENABLED and the walk-around set is on for the
 * leg: DAMAGE_BILLING_ENABLED for the close-rental check-in, DAMAGE_BILLING_ENABLED
 * or PREOPEN_QC_ENABLED for a template leg with `walkaround: 'REQUIRED'`. The
 * pre-open flag alone never holds a rental leg. With condition capture off
 * there is no way to take the set.
 */
import { sql } from '@/lib/db';
import { missingWalkaroundAngles, walkaroundAngleList, walkaroundRequired, type WalkaroundAngle } from '@/lib/damageBilling/walkaround';
import { walkaroundSetOnLeg } from '@/lib/preopen/walkaroundFlag';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';
import type { Exec } from '@/server/vehicleCondition/txn';

export const WALKAROUND_INCOMPLETE_CODE = 'WALKAROUND_INCOMPLETE';

/** Routes answer 409 WALKAROUND_INCOMPLETE with `sectionKey` and `missing` angle codes. */
export class WalkaroundIncompleteError extends Error {
  readonly sectionKey: string;
  readonly missing: WalkaroundAngle[];
  constructor(sectionKey: string, missing: WalkaroundAngle[]) {
    super(`Walk-around photos missing: ${walkaroundAngleList(missing)}`);
    this.name = 'WalkaroundIncompleteError';
    this.sectionKey = sectionKey;
    this.missing = missing;
  }
}

/** Whether signing into `sectionKey` must check the walk-around set. */
export function walkaroundGateApplies(template: VoucherTemplate, sectionKey: string): boolean {
  if (!conditionEnabled()) return false;
  const spec = template.sections.find((s) => s.key === sectionKey)?.condition;
  return spec !== undefined && walkaroundSetOnLeg(spec) && walkaroundRequired(spec, sectionKey);
}

/** Throws {@link WalkaroundIncompleteError} when the leg's condition lacks any angle (no condition = all missing). */
export async function assertWalkaroundComplete(
  exec: Exec,
  template: VoucherTemplate,
  voucherId: number,
  sectionKey: string,
): Promise<void> {
  if (!walkaroundGateApplies(template, sectionKey)) return;
  const r = await exec()
    .input('voucher_id', sql.Int, voucherId)
    .input('section_key', sql.NVarChar(60), sectionKey)
    .query<{ angle: string | null }>(
      `SELECT p.angle FROM fc_vehicle_condition_photos p
       JOIN fc_vehicle_conditions c ON c.id = p.condition_id
       WHERE c.voucher_id = @voucher_id AND c.section_key = @section_key AND p.kind = 'WALKAROUND'`,
    );
  const missing = missingWalkaroundAngles(r.recordset.map((p) => ({ kind: 'WALKAROUND', angle: p.angle })));
  if (missing.length > 0) throw new WalkaroundIncompleteError(sectionKey, missing);
}
