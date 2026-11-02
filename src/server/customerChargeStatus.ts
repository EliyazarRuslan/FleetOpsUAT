/**
 * Waive / dispute a customer charge — the row-level rules behind
 * /api/customer-charges/[id]/waive and /dispute, shared with the damage
 * settlement outcome (spec 2026-10-26 §7) so both paths flip a charge the
 * same way: eligible statuses, the "Waive: …" / "Dispute: …" line appended to
 * the description (capped at 1000), approved_by on a waive.
 *
 * Callers pass an executor (pool or transaction). All SQL is parameterised.
 */
import { sql } from '@/lib/db';
import { CHARGE_DISPUTABLE, CHARGE_WAIVABLE, OUTCOME_DISPUTABLE } from '@/lib/damageBilling/settlement';
import type { ChargeExecutor } from './customerCharges';

export { CHARGE_DISPUTABLE, CHARGE_WAIVABLE, OUTCOME_DISPUTABLE };

export interface ChargeStatusRow {
  status: string;
  description: string | null;
  amount: number;
  customerCode: string;
}

/** The charge's status fields, or null; `lock` takes UPDLOCK (inside a transaction). */
export async function readChargeStatus(exec: ChargeExecutor, id: string, lock = false): Promise<ChargeStatusRow | null> {
  const hint = lock ? ' WITH (UPDLOCK, ROWLOCK)' : '';
  const r = await exec.request().input('id', sql.NVarChar(100), id)
    .query(`SELECT status, description, amount, customer_code FROM fc_customer_charges${hint} WHERE id = @id`);
  const row = r.recordset[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    status: String(row.status ?? ''),
    description: row.description == null ? null : String(row.description),
    amount: Number(row.amount ?? 0),
    customerCode: String(row.customer_code ?? ''),
  };
}

/** Existing description + one note line, capped at the column's 1000 chars. */
export function appendChargeNote(description: string | null, note: string): string {
  const next = description ? `${description}\n${note}` : note;
  return next.length > 1000 ? next.slice(0, 1000) : next;
}

/** DRAFT / SENT / DISPUTED → WAIVED (caller checked eligibility). */
export async function waiveChargeRow(
  exec: ChargeExecutor, id: string, row: Pick<ChargeStatusRow, 'description'>, reason: string, approvedBy: number,
): Promise<void> {
  await exec.request()
    .input('id', sql.NVarChar(100), id)
    .input('description', sql.NVarChar(1000), appendChargeNote(row.description, `Waive: ${reason}`))
    .input('approved_by', sql.Int, approvedBy)
    .query(`
      UPDATE fc_customer_charges
      SET status = 'WAIVED',
          description = @description,
          approved_by_user_id = @approved_by,
          updated_at = GETDATE()
      WHERE id = @id
    `);
}

/** SENT → DISPUTED (the /dispute route), or DRAFT / SENT → DISPUTED (damage settlement outcome). Caller checked eligibility. */
export async function disputeChargeRow(
  exec: ChargeExecutor, id: string, row: Pick<ChargeStatusRow, 'description'>, reason: string,
): Promise<void> {
  await exec.request()
    .input('id', sql.NVarChar(100), id)
    .input('description', sql.NVarChar(1000), appendChargeNote(row.description, `Dispute: ${reason}`))
    .query(`
      UPDATE fc_customer_charges
      SET status = 'DISPUTED',
          description = @description,
          updated_at = GETDATE()
      WHERE id = @id
    `);
}
