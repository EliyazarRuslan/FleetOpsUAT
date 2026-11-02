// Reads the settle step needs beside the assessment row (spec 2026-10-26 §7):
// the linked customer charge, the default customer email(s) and the vehicle
// master id for the charge's vehicle link. Parameterised; read-only.
import { sql } from '@/lib/db';
import { validEmail } from '@/server/vehicleCondition/prefill';
import { normalizePlate, PLATE_NORM_SQL } from '@/server/vehicleCondition/rows';
import { rows, strOrNull } from '@/server/vendorPortal/sqlRows';
import type { Exec } from './txn';

export interface LinkedCharge { id: string; ref: string; status: string }

export async function readLinkedCharge(exec: Exec, chargeId: string | null): Promise<LinkedCharge | null> {
  if (!chargeId) return null;
  const r = rows(await exec().input('id', sql.NVarChar(100), chargeId)
    .query('SELECT id, charge_ref, status FROM fc_customer_charges WHERE id = @id'))[0];
  return r ? { id: String(r.id), ref: String(r.charge_ref ?? ''), status: String(r.status ?? '') } : null;
}

/**
 * Who the settlement goes to by default, best first, de-duplicated and valid:
 * the address the CCR sent the customer's condition copy to at the counter
 * (fc_vehicle_voucher_forms.customer_email, stamped by sendCopy), then the
 * customer master's email (fc_customers.email — the same source the voucher
 * prefill uses). The CCE can edit the list before sending.
 */
export async function defaultRecipients(exec: Exec, voucherId: number, customerCode: string | null): Promise<string[]> {
  const r = rows(await exec()
    .input('voucher_id', sql.Int, voucherId)
    .input('customer_code', sql.NVarChar(50), customerCode)
    .query(`
      SELECT (SELECT customer_email FROM fc_vehicle_voucher_forms WHERE id = @voucher_id) AS voucher_email,
             (SELECT TOP 1 email FROM fc_customers WHERE customer_code = @customer_code) AS master_email`))[0];
  const emails = [validEmail(strOrNull(r?.voucher_email)), validEmail(strOrNull(r?.master_email))].filter((e): e is string => e !== null);
  return [...new Set(emails)];
}

/** vehicles.id for the plate (the charge's vehicle link), or null. Both sides normalised (spaces, case). */
export async function vehicleIdOf(exec: Exec, plate: string): Promise<string | null> {
  const r = rows(await exec().input('plate', sql.NVarChar(50), normalizePlate(plate))
    .query(`SELECT TOP 1 id FROM vehicles WHERE ${PLATE_NORM_SQL('vehicle_number')} = @plate`))[0];
  return strOrNull(r?.id);
}
