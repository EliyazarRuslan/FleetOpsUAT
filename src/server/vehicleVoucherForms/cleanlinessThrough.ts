/**
 * Damage billing (spec 2026-10-26 §4): the voucher's cleanliness answer is
 * written through to the matching condition row's `cleanliness` (YES → CLEAN,
 * NO → DIRTY, unanswered → NULL), so the condition record the damage
 * assessment reads is self-contained. Runs on the form save's transaction,
 * after the voucher row lock (global lock order voucher → condition), and
 * only touches unlocked rows — a signed leg's condition never changes.
 * A condition row created later picks the answer up in upsertCondition.
 */
import { sql } from '@/lib/db';
import { cleanlinessSections, conditionCleanlinessFrom } from '@/lib/damageBilling/cleanliness';
import { damageBillingEnabled } from '@/lib/damageBilling/flag';
import type { VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import type { Exec } from '@/server/vehicleCondition/txn';

export async function writeCleanlinessThrough(
  exec: Exec,
  template: VoucherTemplate,
  voucherId: number,
  formData: VoucherFormData,
): Promise<void> {
  if (!damageBillingEnabled()) return;
  for (const sectionKey of cleanlinessSections(template)) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- runs on the save's mssql transaction connection (serialized), in lock order
    await exec()
      .input('voucher_id', sql.Int, voucherId)
      .input('section_key', sql.NVarChar(60), sectionKey)
      .input('cleanliness', sql.VarChar(16), conditionCleanlinessFrom(formData, sectionKey))
      .query(`UPDATE fc_vehicle_conditions SET cleanliness = @cleanliness, updated_at = GETDATE()
        WHERE voucher_id = @voucher_id AND section_key = @section_key AND locked_at IS NULL
          AND ISNULL(cleanliness, '') <> ISNULL(@cleanliness, '')`);
  }
}
