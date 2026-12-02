import { sql } from '@/lib/db';
import { jobCodeOf, parseLimousineNotes } from '@/lib/limousineTrip';
import { masterCreditState, type MasterCreditClaim } from '@/lib/limousineAccountRates';

export const MASTER_CREDITS_MISSING = 'Limousine Credits are not set up yet — run scripts/add-limousine-master-credits.ts';

/** Whether scripts/add-limousine-master-credits.ts has run (the credits column and the claims table exist). */
export async function masterCreditsReady(request: sql.Request): Promise<boolean> {
  const result = await request.query<{ ready: boolean }>(`
    SELECT CAST(CASE WHEN COL_LENGTH('dbo.fc_limousine_account_master_rates', 'credits') IS NOT NULL
      AND COL_LENGTH('dbo.fc_limousine_master_credit_claims', 'refunded') IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS ready
  `);
  return Boolean(result.recordset[0]?.ready);
}

export interface MasterCreditSummary {
  credits: number | null;
  /** Claims whose credit is consumed (see masterCreditState). */
  creditsUsed: number;
  /** Claims still held for a job not yet Completed — no other job can take them. */
  creditsReserved: number;
  creditClaims: MasterCreditClaim[];
}

const NO_CREDITS: MasterCreditSummary = { credits: null, creditsUsed: 0, creditsReserved: 0, creditClaims: [] };

type ClaimRow = {
  booking_id: string; claimed_at: Date | string; refunded: boolean;
  start_date: string | null; notes: string | null; status: string | null;
};

/** A contract period's credits and the jobs that claimed them (newest first). Each
 *  claim's state comes from its job (status, Job type, cancellation) at read time,
 *  so no completion, assignment or cancellation path needs a hook. */
export async function readMasterCreditSummary(pool: { request(): sql.Request }, periodId: string): Promise<MasterCreditSummary> {
  if (!await masterCreditsReady(pool.request())) return NO_CREDITS;
  const period = await pool.request().input('period_id', sql.UniqueIdentifier, periodId)
    .query<{ credits: number | null }>('SELECT credits FROM dbo.fc_limousine_account_master_rates WHERE id = @period_id');
  const claims = await pool.request().input('period_id', sql.UniqueIdentifier, periodId).query<ClaimRow>(`
    SELECT c.booking_id, c.claimed_at, c.refunded, CONVERT(varchar(10), b.start_date, 23) AS start_date, b.notes, b.status
    FROM dbo.fc_limousine_master_credit_claims c
    LEFT JOIN bookings b ON b.id = c.booking_id
    WHERE c.period_id = @period_id
    ORDER BY c.claimed_at DESC
  `);
  const cancelled = await cancelledJobs(pool, periodId);
  const creditClaims = claims.recordset.map((row): MasterCreditClaim => ({
    bookingId: row.booking_id,
    jobCode: jobCodeOf(row.notes),
    pickupDate: row.start_date,
    claimedAt: row.claimed_at instanceof Date ? row.claimed_at.toISOString() : String(row.claimed_at),
    cancelled: cancelled.has(row.booking_id.toLowerCase()),
    state: masterCreditState({
      refunded: Boolean(row.refunded),
      completed: row.status === 'COMPLETED',
      outsourced: parseLimousineNotes(row.notes).jobType === 'OUTSOURCE',
      cancelled: cancelled.has(row.booking_id.toLowerCase()),
    }),
  }));
  const creditsUsed = creditClaims.filter((claim) => claim.state === 'USED').length;
  const creditsReserved = creditClaims.filter((claim) => claim.state === 'HELD').length;
  return { credits: period.recordset[0]?.credits ?? null, creditsUsed, creditsReserved, creditClaims };
}

/** Claimed jobs of the period that are cancelled (empty before the cancellations table exists). */
async function cancelledJobs(pool: { request(): sql.Request }, periodId: string): Promise<Set<string>> {
  const result = await pool.request().input('period_id', sql.UniqueIdentifier, periodId).query<{ booking_id: string }>(`
    IF OBJECT_ID('dbo.fc_limousine_job_cancellations', 'U') IS NOT NULL
      SELECT x.booking_id FROM dbo.fc_limousine_job_cancellations x
      JOIN dbo.fc_limousine_master_credit_claims c ON c.booking_id = x.booking_id
      WHERE c.period_id = @period_id
    ELSE
      SELECT CAST(NULL AS UNIQUEIDENTIFIER) AS booking_id WHERE 1 = 0
  `);
  return new Set(result.recordset.map((row) => String(row.booking_id).toLowerCase()));
}

/** Sets a period's credits. Refuses a number below the credits used or held. */
export async function setMasterCredits(tx: sql.Transaction, periodId: string, credits: number | null): Promise<string | null> {
  if (!await masterCreditsReady(new sql.Request(tx))) return credits === null ? null : MASTER_CREDITS_MISSING;
  const used = await new sql.Request(tx).input('period_id', sql.UniqueIdentifier, periodId)
    .query<{ used: number }>('SELECT COUNT(*) AS used FROM dbo.fc_limousine_master_credit_claims WHERE period_id = @period_id AND refunded = 0');
  const claimed = used.recordset[0]?.used ?? 0;
  if (claimed > (credits ?? 0)) return `${claimed} credit${claimed === 1 ? ' is' : 's are'} already used or held for jobs — Limousine Credits cannot be lower.`;
  await new sql.Request(tx).input('period_id', sql.UniqueIdentifier, periodId).input('credits', sql.Int, credits)
    .query('UPDATE dbo.fc_limousine_account_master_rates SET credits = @credits WHERE id = @period_id');
  return null;
}

/** Holds one credit of the account's Master contract covering the pickup date for
 *  a new Transfer job, inside the job's create transaction. It is consumed once the
 *  job is Completed or outsourced, and released if the job is deleted (or cancelled
 *  with the credit refunded). Returns why it can't. */
export async function claimMasterCredit(
  tx: sql.Transaction, accountId: string, pickupDate: string, bookingId: string, userId: number,
): Promise<string | null> {
  if (!await masterCreditsReady(new sql.Request(tx))) return MASTER_CREDITS_MISSING;
  // Same lock as Master contract edits, so a credits change can't race the claim.
  const found = await new sql.Request(tx)
    .input('account_id', sql.UniqueIdentifier, accountId)
    .input('service_date', sql.Date, pickupDate)
    .query<{ id: string; credits: number | null; used: number }>(`
      DECLARE @lock INT;
      DECLARE @resource NVARCHAR(255) = CONCAT('limousine-account-master-rates:', CONVERT(NVARCHAR(36), @account_id));
      EXEC @lock = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
      IF @lock < 0 THROW 50001, 'Could not reserve a Limousine credit — try again', 1;
      SELECT TOP (1) p.id, p.credits,
        (SELECT COUNT(*) FROM dbo.fc_limousine_master_credit_claims c WHERE c.period_id = p.id AND c.refunded = 0) AS used
      FROM dbo.fc_limousine_account_master_rates p
      WHERE p.account_id = @account_id AND p.effective_from <= @service_date
        AND (p.effective_to IS NULL OR p.effective_to >= @service_date)
      ORDER BY p.effective_from DESC
    `);
  const period = found.recordset[0];
  if (!period) return 'This account has no Master contract on the pickup date.';
  if ((period.credits ?? 0) <= period.used) return 'No Limousine credits left on this Master contract.';
  await new sql.Request(tx)
    .input('period_id', sql.UniqueIdentifier, period.id)
    .input('booking_id', sql.UniqueIdentifier, bookingId)
    .input('claimed_by', sql.Int, userId)
    .query('INSERT INTO dbo.fc_limousine_master_credit_claims (period_id, booking_id, claimed_by) VALUES (@period_id, @booking_id, @claimed_by)');
  return null;
}

/** The job's Limousine credit claim, if any (null before the migration). */
export async function jobMasterCredit(pool: { request(): sql.Request }, bookingId: string): Promise<{ refunded: boolean } | null> {
  if (!await masterCreditsReady(pool.request())) return null;
  const result = await pool.request().input('booking_id', sql.UniqueIdentifier, bookingId)
    .query<{ refunded: boolean }>('SELECT refunded FROM dbo.fc_limousine_master_credit_claims WHERE booking_id = @booking_id');
  const row = result.recordset[0];
  return row ? { refunded: Boolean(row.refunded) } : null;
}

/** Marks a cancelled job's credit refunded (back to its contract) or not. A job that
 *  is no longer cancelled always keeps its credit. No-op when the job claimed none.
 *  Taking a refunded credit back needs one still free on the contract. Returns why it can't. */
export async function setMasterCreditRefund(tx: sql.Transaction, bookingId: string, refunded: boolean): Promise<string | null> {
  if (!await masterCreditsReady(new sql.Request(tx))) return null;
  const claim = await new sql.Request(tx).input('booking_id', sql.UniqueIdentifier, bookingId)
    .query<{ period_id: string; account_id: string; refunded: boolean }>(`
      SELECT c.period_id, p.account_id, c.refunded
      FROM dbo.fc_limousine_master_credit_claims c
      JOIN dbo.fc_limousine_account_master_rates p ON p.id = c.period_id
      WHERE c.booking_id = @booking_id
    `);
  const row = claim.recordset[0];
  if (!row || Boolean(row.refunded) === refunded) return null;
  if (!refunded) {
    const room = await new sql.Request(tx)
      .input('account_id', sql.UniqueIdentifier, row.account_id)
      .input('period_id', sql.UniqueIdentifier, row.period_id)
      .query<{ free: boolean }>(`
        DECLARE @lock INT;
        DECLARE @resource NVARCHAR(255) = CONCAT('limousine-account-master-rates:', CONVERT(NVARCHAR(36), @account_id));
        EXEC @lock = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
        IF @lock < 0 THROW 50001, 'Could not reserve a Limousine credit — try again', 1;
        SELECT CAST(CASE WHEN ISNULL(p.credits, 0) > (
          SELECT COUNT(*) FROM dbo.fc_limousine_master_credit_claims c WHERE c.period_id = p.id AND c.refunded = 0
        ) THEN 1 ELSE 0 END AS BIT) AS free
        FROM dbo.fc_limousine_account_master_rates p WHERE p.id = @period_id
      `);
    if (!room.recordset[0]?.free) return 'The refunded Limousine credit has been taken by another job — no credits left to put back on this job.';
  }
  await new sql.Request(tx).input('booking_id', sql.UniqueIdentifier, bookingId).input('refunded', sql.Bit, refunded)
    .query('UPDATE dbo.fc_limousine_master_credit_claims SET refunded = @refunded WHERE booking_id = @booking_id');
  return null;
}
