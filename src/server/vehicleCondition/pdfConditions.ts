// Loads what the voucher PDF's condition block needs (plan Task 4.1): the
// voucher's conditions (caller must have the voucher, voucherAccess.ts — 404 otherwise) and any
// baseline that lives on ANOTHER voucher (rental close ← an earlier open).
// Flag off or schema missing → no conditions, so the PDF renders unchanged.
import { getReadPool } from '@/lib/db';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { readConditionDetail, type ConditionDto } from './rows';
import { hasVehicleConditionSchema } from './schema';
import { getConditionsForVoucher } from './store.read';
import type { VoucherCallerRef } from './voucherAccess';
import type { VoucherPdfConditions } from '@/server/vehicleVoucherForms/pdf';

export async function loadVoucherPdfConditions(voucherId: number, caller: VoucherCallerRef): Promise<VoucherPdfConditions> {
  if (!conditionEnabled()) return {};
  const pool = await getReadPool();
  if (!(await hasVehicleConditionSchema(pool))) return {};
  const conditions = await getConditionsForVoucher(voucherId, typeof caller === 'string' ? { mobileUserId: caller } : caller);
  if (conditions.length === 0) return {};
  const own = new Set(conditions.map((c) => c.id));
  const external = [...new Set(conditions.map((c) => c.baselineConditionId))]
    .filter((id): id is string => id !== null && !own.has(id));
  const exec = () => pool.request();
  const baselines = (await Promise.all(external.map((id) => readConditionDetail(exec, id))))
    .filter((c): c is ConditionDto & NonNullable<typeof c> => c !== null);
  return { conditions, baselines };
}
