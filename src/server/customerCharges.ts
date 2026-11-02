/**
 * Shared charge-creation helpers for Module F (Claims / Billing / Incentives).
 *
 * Extracted so both the existing `/api/customer-charges` route and the
 * claim → charge promotion path (see `promoteClaimToCharge` in
 * `customerClaims.ts`) can mint `fc_customer_charges` rows through ONE code
 * path with identical columns, defaults and ref format.
 *
 * The route is expected to be refactored to call `insertCharge` with zero
 * behaviour change. To keep that refactor faithful, this module mirrors the
 * route exactly:
 *   - charge_ref format: `CC-YYYYMMDD-NNNN` (per-day sequence, 4-digit padded)
 *   - id format: `c{base36 time}{16 hex}` (see `newChargeId`)
 *   - INSERT columns + `status 'DRAFT'` default
 *
 * MONEY CONVENTION: DECIMAL(12,2) SGD numbers (e.g. 12.34 = S$12.34), never
 * integer cents.
 *
 * All SQL is parameterized. Multi-write callers pass an `executor` that wraps a
 * transaction so the insert can participate in an atomic unit of work.
 */
import { randomBytes } from 'crypto';
import { getPool, sql } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';

/**
 * Allowed `source_type` values for a customer charge. Mirrors the set in
 * `/api/customer-charges/route.ts`, extended with `'CLAIM'` for charges
 * promoted from an approved customer claim and `'DAMAGE'` for a close-rental
 * damage settlement sent to the customer (spec 2026-10-26 §7). The column has
 * no DB CHECK constraint (prisma/migrations/202605260900_fleetops_flow_closure),
 * so this list is the only gate.
 */
export const CHARGE_SOURCE_TYPES = [
  'BREAKDOWN',
  'JOB',
  'QUOTATION',
  'CLAIM',
  'DAMAGE',
] as const;

export type ChargeSourceType = (typeof CHARGE_SOURCE_TYPES)[number];

/**
 * Minimal executor abstraction so `insertCharge` can run either on a pooled
 * request or inside a `sql.Transaction`. Both `sql.ConnectionPool` and
 * `sql.Transaction` satisfy this via `new sql.Request(executor)`, but callers
 * inside a transaction should pass `{ request: () => new sql.Request(tx) }`.
 */
export interface ChargeExecutor {
  request(): sql.Request;
}

/** Input for a single `fc_customer_charges` insert. */
export interface NewChargeInput {
  /** Discriminator for what originated the charge. */
  sourceType: ChargeSourceType;
  customerCode: string;
  customerName: string;
  category: string;
  /** Pre-tax amount, SGD decimal. */
  amount: number;
  /** GST/tax amount, SGD decimal. Null when not separately tracked. */
  taxAmount?: number | null;
  description?: string | null;
  breakdownId?: string | null;
  jobId?: string | null;
  quotationId?: number | null;
  vehicleId?: string | null;
  /** Back-reference to the originating `fc_customer_claims.id`, if any. */
  claimId?: string | null;
}

/**
 * Mint a new charge id. Mirrors `newId()` in the existing charges route:
 * `c` + base36 epoch ms + 16 hex chars of randomness.
 */
export function newChargeId(): string {
  return `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
}

/** `YYYYMMDD` stamp for the current Singapore day (mirrors the route's `todayStamp`). */
function todayStamp(): string {
  return todaySg().replace(/-/g, '');
}

/**
 * Generate the next `charge_ref` (`CC-YYYYMMDD-NNNN`) for today by counting
 * existing same-day rows. Matches the existing route's generator exactly.
 *
 * Not collision-proof under concurrency — callers must retry on a unique
 * violation (mirrors the route's `tryInsert` retry loop).
 *
 * @param executor optional pool/transaction request source; defaults to the
 *   write pool.
 */
export async function generateChargeRef(executor?: ChargeExecutor): Promise<string> {
  const exec: ChargeExecutor = executor ?? (await getPool());
  const stamp = todayStamp();
  const seqResult = await exec
    .request()
    .input('stamp', sql.NVarChar(20), stamp)
    .query(`
      SELECT COUNT(*) AS cnt FROM fc_customer_charges
      WHERE CONVERT(varchar(8), created_at, 112) = @stamp
    `);
  const seq = Number(seqResult.recordset[0]?.cnt ?? 0) + 1;
  return `CC-${stamp}-${String(seq).padStart(4, '0')}`;
}

/**
 * Insert one `fc_customer_charges` row and return its id + ref.
 *
 * Reuses the exact column list, `status 'DRAFT'` default and timestamp
 * handling of the existing route so behaviour is identical whether called from
 * the route or from claim promotion. `claim_id` is set when provided.
 *
 * @param input charge fields.
 * @param createdByUserId fc user id recorded in `created_by_user_id`.
 * @param executor optional pool/transaction request source; defaults to the
 *   write pool. Pass a transaction-backed executor to run inside an atomic
 *   multi-write unit (e.g. claim promotion).
 */
export async function insertCharge(
  input: NewChargeInput,
  createdByUserId: number,
  executor?: ChargeExecutor,
): Promise<{ id: string; chargeRef: string }> {
  const exec: ChargeExecutor = executor ?? (await getPool());
  const chargeRef = await generateChargeRef(exec);
  const id = newChargeId();

  await exec
    .request()
    .input('id', sql.NVarChar(100), id)
    .input('charge_ref', sql.NVarChar(50), chargeRef)
    .input('source_type', sql.NVarChar(32), input.sourceType)
    .input('breakdown_id', sql.NVarChar(100), input.breakdownId ?? null)
    .input('job_id', sql.NVarChar(100), input.jobId ?? null)
    .input('quotation_id', sql.Int, input.quotationId ?? null)
    .input('customer_code', sql.NVarChar(50), input.customerCode)
    .input('customer_name', sql.NVarChar(255), input.customerName)
    .input('vehicle_id', sql.NVarChar(100), input.vehicleId ?? null)
    .input('category', sql.NVarChar(50), input.category)
    .input('amount', sql.Decimal(12, 2), input.amount)
    .input('tax_amount', sql.Decimal(12, 2), input.taxAmount ?? null)
    .input('description', sql.NVarChar(1000), input.description ?? null)
    .input('claim_id', sql.NVarChar(100), input.claimId ?? null)
    .input('created_by', sql.Int, createdByUserId)
    .query(`
      INSERT INTO fc_customer_charges
        (id, charge_ref, source_type, breakdown_id, job_id, quotation_id,
         customer_code, customer_name, vehicle_id, category, amount, tax_amount,
         status, description, claim_id, created_by_user_id, created_at, updated_at)
      VALUES
        (@id, @charge_ref, @source_type, @breakdown_id, @job_id, @quotation_id,
         @customer_code, @customer_name, @vehicle_id, @category, @amount, @tax_amount,
         'DRAFT', @description, @claim_id, @created_by, GETDATE(), GETDATE())
    `);

  return { id, chargeRef };
}
