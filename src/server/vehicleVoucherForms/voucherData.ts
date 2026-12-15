import { sql } from '@/lib/db';
import type { VoucherFormData } from '@/lib/vehicleVouchers/types';
import type { Exec } from '@/server/vehicleCondition/txn';
import { RETURNING, type VoucherRow } from './voucherRows';

/** Step 1 of the global lock order: the voucher row, held to commit. */
export async function lockVoucherRow(exec: Exec, id: number): Promise<VoucherRow | null> {
  const r = await exec()
    .input('id', sql.Int, id)
    .query<VoucherRow>(`SELECT * FROM fc_vehicle_voucher_forms WITH (UPDLOCK, HOLDLOCK) WHERE id = @id`);
  return r.recordset[0] ?? null;
}

// Only after locking the row and checking the affected sections in this transaction.
export async function writeDraftData(exec: Exec, id: number, data: VoucherFormData) {
  const result = await exec()
    .input('id', sql.Int, id)
    .input('form_data', sql.NVarChar(sql.MAX), JSON.stringify(data))
    .query<VoucherRow>(`
      ${RETURNING.declare}
      UPDATE fc_vehicle_voucher_forms
      SET form_data = @form_data, updated_at = GETDATE()
      ${RETURNING.output}
      WHERE id = @id AND status = 'DRAFT';
      ${RETURNING.select}
    `);
  return result.recordset[0];
}
