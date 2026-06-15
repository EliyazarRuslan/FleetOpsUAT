import { randomBytes } from 'crypto';
import { getPool, sql } from '@/lib/db';

/**
 * Issues a voucher into the `vouchers` table (the rental-movement voucher
 * ledger — distinct from the goodwill `fc_vouchers` table owned by the
 * breakdown/recovery flow).
 *
 * voucher_ref = 'V-' + yyMMdd + 6 hex chars (e.g. 'V-260615a1f3c9').
 * status      = 'ISSUED'.
 * valid_until = now + validDays (default 30).
 */
export interface IssueVoucherArgs {
  bookingId?: string;
  recoveryId?: string;
  customerCode?: string;
  customerName?: string;
  voucherType: string;
  amount?: number;
  description?: string;
  createdBy: number;
  validDays?: number;
}

export interface IssueVoucherResult {
  id: number;
  voucherRef: string;
}

/** 'V-' + yyMMdd + 6 hex chars. */
function generateVoucherRef(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hex = randomBytes(3).toString('hex'); // 6 hex chars
  return `V-${yy}${mm}${dd}${hex}`;
}

/** Max insert attempts before giving up on a unique voucher_ref. */
const MAX_REF_ATTEMPTS = 3;

/**
 * True for SQL Server unique-constraint / unique-index violations:
 *  - 2627: violation of PRIMARY KEY / UNIQUE constraint
 *  - 2601: cannot insert duplicate key row in object with unique index
 */
function isDuplicateKeyError(err: unknown): boolean {
  const number = (err as { number?: number } | null)?.number;
  return number === 2627 || number === 2601;
}

export async function issueVoucher(args: IssueVoucherArgs): Promise<IssueVoucherResult> {
  const {
    bookingId,
    recoveryId,
    customerCode,
    customerName,
    voucherType,
    amount,
    description,
    createdBy,
    validDays = 30,
  } = args;

  const validUntil = new Date(Date.now() + validDays * 86_400_000);
  const pool = await getPool();

  // Retry on the (rare) duplicate-key collision by regenerating the ref. With
  // 6 hex chars a same-day collision is unlikely, but the loop makes the insert
  // robust under concurrent issuance.
  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_REF_ATTEMPTS; attempt += 1) {
    const voucherRef = generateVoucherRef();
    try {
      const result = await pool
        .request()
        .input('voucherRef', sql.NVarChar(50), voucherRef)
        .input('bookingId', sql.NVarChar(100), bookingId ?? null)
        .input('recoveryId', sql.NVarChar(100), recoveryId ?? null)
        .input('customerCode', sql.NVarChar(50), customerCode ?? null)
        .input('customerName', sql.NVarChar(255), customerName ?? null)
        .input('voucherType', sql.NVarChar(32), voucherType)
        .input('amount', sql.Decimal(12, 2), amount ?? null)
        .input('description', sql.NVarChar(1000), description ?? null)
        .input('status', sql.NVarChar(32), 'ISSUED')
        .input('validUntil', sql.DateTime2, validUntil)
        .input('createdBy', sql.Int, createdBy)
        .query(`
          INSERT INTO vouchers (
            voucher_ref, booking_id, recovery_id, customer_code, customer_name,
            voucher_type, amount, description, status, valid_until, created_by,
            created_at, updated_at
          )
          OUTPUT INSERTED.id
          VALUES (
            @voucherRef, @bookingId, @recoveryId, @customerCode, @customerName,
            @voucherType, @amount, @description, @status, @validUntil, @createdBy,
            SYSUTCDATETIME(), SYSUTCDATETIME()
          )
        `);

      const id = result.recordset[0]?.id as number;
      return { id, voucherRef };
    } catch (err) {
      lastError = err;
      if (!isDuplicateKeyError(err)) throw err;
      // Duplicate voucher_ref — regenerate and try again.
    }
  }

  throw lastError ?? new Error('Failed to issue voucher: ref collision');
}
