/**
 * Incentive accrual + ledger (Module F, Layer 1).
 *
 * Rates live in `fc_incentive_rules` (job_type, role → amount, active). Accrued
 * incentives land in `fc_incentives`. The `quotations`-style raw-SQL pattern is
 * used throughout — these tables (rules) and the new `fc_incentives` columns are
 * not all modelled in Prisma, so everything goes through parameterized raw SQL
 * on the write pool.
 *
 * Money columns are DECIMAL(12,2) SGD amounts (NOT cents).
 */
import { getPool, sql } from '@/lib/db';

/** Standard API envelope for route-facing reads/mutations. */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface IncentiveRule {
  id: number;
  jobType: string;
  role: string;
  amount: number;
  label?: string;
  active: boolean;
}

export interface IncentiveLedgerRow {
  id: string;
  person: string;
  userId: number | null;
  jobId: string | null;
  jobType: string;
  role: string | null;
  amount: number;
  status: string;
  periodMonth: string | null;
  sourceRef: string | null;
  createdAt: string | null;
  paidAt: string | null;
  approvedAt: string | null;
}

export interface IncentivePersonSummary {
  name: string;
  userId?: number;
  total: number;
  count: number;
}

export interface IncentiveTypeSummary {
  jobType: string;
  total: number;
  count: number;
}

export interface IncentiveSummary {
  byPerson: IncentivePersonSummary[];
  byType: IncentiveTypeSummary[];
  totals: {
    total: number;
    count: number;
    pending: number;
    approved: number;
    paid: number;
  };
}

export interface LedgerFilters {
  status?: string;
  periodMonth?: string;
  userId?: number;
  jobType?: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function isoOrNull(value: any): string | null {
  return value instanceof Date ? value.toISOString() : null;
}

function mapRule(row: any): IncentiveRule {
  return {
    id: row.id,
    jobType: row.job_type,
    role: row.role,
    amount: Number(row.amount),
    label: row.label ?? undefined,
    active: row.active === true || row.active === 1,
  };
}

function mapLedgerRow(row: any): IncentiveLedgerRow {
  return {
    id: row.id,
    person: row.driver_name,
    userId: row.user_id ?? null,
    jobId: row.job_id ?? null,
    jobType: row.job_type,
    role: row.role ?? null,
    amount: Number(row.amount),
    status: row.status,
    periodMonth: row.period_month ?? null,
    sourceRef: row.source_ref ?? null,
    createdAt: isoOrNull(row.created_at),
    paidAt: isoOrNull(row.paid_at),
    approvedAt: isoOrNull(row.approved_at),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * In-memory cache of active incentive rules for fast rate resolution on the
 * job-completion hot path. fc_incentive_rules is tiny and rarely changes, so we
 * load it once and reuse it for a short TTL. Invalidated on every rule upsert.
 *
 * Keyed by `${jobType}|${role}` → amount; only active=1 rules are stored.
 */
let activeRateCache: { rates: Map<string, number>; at: number } | null = null;
const RULES_CACHE_MS = 5 * 60_000; // 5 minutes

function invalidateRateCache(): void {
  activeRateCache = null;
}

/** Load all active rules into a (jobType|role → amount) map. */
async function loadActiveRates(): Promise<Map<string, number>> {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT job_type, role, amount
    FROM fc_incentive_rules
    WHERE active = 1
  `);
  const rates = new Map<string, number>();
  /* eslint-disable @typescript-eslint/no-explicit-any */
  for (const row of result.recordset as any[]) {
    rates.set(`${row.job_type}|${row.role}`, Number(row.amount));
  }
  /* eslint-enable @typescript-eslint/no-explicit-any */
  return rates;
}

async function getActiveRates(): Promise<Map<string, number>> {
  if (activeRateCache && Date.now() - activeRateCache.at < RULES_CACHE_MS) {
    return activeRateCache.rates;
  }
  const rates = await loadActiveRates();
  activeRateCache = { rates, at: Date.now() };
  return rates;
}

/** All incentive rules, ordered by job type then role. */
export async function listIncentiveRules(): Promise<IncentiveRule[]> {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT id, job_type, role, amount, label, active
    FROM fc_incentive_rules
    ORDER BY job_type ASC, role ASC
  `);
  return result.recordset.map(mapRule);
}

/**
 * Upsert a rule keyed on (job_type, role). MERGE keeps the UNIQUE(job_type,role)
 * constraint honest under concurrency.
 */
export async function upsertIncentiveRule(
  input: { jobType: string; role: string; amount: number; label?: string; active?: boolean },
  updatedByUserId: number,
): Promise<void> {
  const pool = await getPool();
  await pool
    .request()
    .input('jobType', sql.VarChar(40), input.jobType)
    .input('role', sql.VarChar(40), input.role)
    .input('amount', sql.Decimal(12, 2), input.amount)
    .input('label', sql.NVarChar(255), input.label ?? null)
    .input('active', sql.Bit, input.active ?? true)
    .input('updatedBy', sql.Int, updatedByUserId)
    .query(`
      MERGE fc_incentive_rules AS target
      USING (SELECT @jobType AS job_type, @role AS role) AS source
        ON target.job_type = source.job_type AND target.role = source.role
      WHEN MATCHED THEN
        UPDATE SET amount = @amount, label = @label, active = @active,
                   updated_by_user_id = @updatedBy, updated_at = SYSDATETIME()
      WHEN NOT MATCHED THEN
        INSERT (job_type, role, amount, label, active, updated_by_user_id, updated_at, created_at)
        VALUES (@jobType, @role, @amount, @label, @active, @updatedBy, SYSDATETIME(), SYSDATETIME());
    `);
  // Rules changed — drop the cached rate map so resolveRate reloads on next use.
  invalidateRateCache();
}

/**
 * Resolve the active rate for a (jobType, role): exact match first, then the
 * (jobType, 'ANY') fallback, else 0. Only active=1 rules count.
 *
 * Reads from the in-memory active-rules cache (load-once with a 5min TTL,
 * invalidated on upsert) — no per-completion DB round-trip on the hot path.
 */
export async function resolveRate(jobType: string, role: string): Promise<number> {
  const rates = await getActiveRates();
  // Exact (jobType, role) match wins; otherwise fall back to (jobType, 'ANY').
  const exact = rates.get(`${jobType}|${role}`);
  if (exact !== undefined) return exact;
  const fallback = rates.get(`${jobType}|ANY`);
  if (fallback !== undefined) return fallback;
  return 0;
}

interface AccrualArgs {
  jobId: string;
  jobType: string;
  completerName: string;
  completerUserId?: number;
  role?: string;
  sourceRef?: string;
}

/** Pure compute — returns the resolved rate for the job, no write. */
export async function computeIncentiveForJob(args: AccrualArgs): Promise<number> {
  return resolveRate(args.jobType, args.role ?? 'ANY');
}

/**
 * Best-effort, idempotent accrual called from job-completion hooks. Inserts a
 * PENDING incentive at the resolved rate. Relies on the filtered unique index
 * UX_fc_inc_jobonce(job_id) for idempotency. NEVER throws — completion must not
 * break if accrual fails. Skips when the resolved rate is 0.
 */
export async function accrueIncentiveForJob(args: AccrualArgs): Promise<void> {
  try {
    const role = args.role ?? 'ANY';
    const amount = await resolveRate(args.jobType, role);
    if (amount <= 0) return;

    const pool = await getPool();
    await pool
      .request()
      .input('id', sql.NVarChar(100), `inc_${args.jobId}`)
      .input('driverName', sql.NVarChar(255), args.completerName)
      .input('userId', sql.Int, args.completerUserId ?? null)
      .input('jobId', sql.NVarChar(100), args.jobId)
      .input('jobType', sql.NVarChar(50), args.jobType)
      .input('role', sql.VarChar(40), role)
      .input('amount', sql.Decimal(12, 2), amount)
      .input('sourceRef', sql.NVarChar(100), args.sourceRef ?? null)
      .query(`
        INSERT INTO fc_incentives (
          id, driver_name, user_id, job_id, job_type, role, amount,
          status, period_month, source_ref, earned_at, created_at
        )
        VALUES (
          @id, @driverName, @userId, @jobId, @jobType, @role, @amount,
          'PENDING', FORMAT(SYSDATETIME(), 'yyyy-MM'), @sourceRef, SYSDATETIME(), SYSDATETIME()
        );
      `);
  } catch (error) {
    // Best-effort: swallow unique-violation (job already accrued) and any other
    // error so a completion hook never fails because of incentive accrual.
    console.error('accrueIncentiveForJob failed (non-fatal)', error);
  }
}

/**
 * Backwards-compatible shim for the original positional signature
 * `createIncentiveForJob(jobId, driverName, jobType)`. Delegates to the
 * object-based accrual above so existing callers keep working unchanged.
 */
export async function createIncentiveForJob(
  jobId: string,
  driverName: string,
  jobType: string,
): Promise<void> {
  return accrueIncentiveForJob({ jobId, jobType, completerName: driverName });
}

/**
 * Ledger rows, newest first, filtered by status/period/user/jobType.
 * Capped at `limit` rows (default 200) to keep the result bounded.
 */
export async function listLedger(
  filters: LedgerFilters = {},
  limit = 200,
): Promise<IncentiveLedgerRow[]> {
  const pool = await getPool();
  const request = pool.request();
  const conditions: string[] = [];
  // Clamp to a sane positive integer; FETCH NEXT requires a non-negative value.
  const safeLimit = Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 200));
  request.input('limit', sql.Int, safeLimit);

  if (filters.status) {
    request.input('status', sql.VarChar(32), filters.status);
    conditions.push('status = @status');
  }
  if (filters.periodMonth) {
    request.input('periodMonth', sql.VarChar(7), filters.periodMonth);
    conditions.push('period_month = @periodMonth');
  }
  if (filters.userId != null) {
    request.input('userId', sql.Int, filters.userId);
    conditions.push('user_id = @userId');
  }
  if (filters.jobType) {
    request.input('jobType', sql.NVarChar(50), filters.jobType);
    conditions.push('job_type = @jobType');
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const result = await request.query(`
    SELECT id, driver_name, user_id, job_id, job_type, role, amount,
           status, period_month, source_ref, created_at, paid_at, approved_at
    FROM fc_incentives
    ${where}
    ORDER BY created_at DESC, id DESC
    OFFSET 0 ROWS FETCH NEXT @limit ROWS ONLY
  `);
  return result.recordset.map(mapLedgerRow);
}

/** Aggregate ledger summary, optionally scoped to a period (YYYY-MM). */
export async function getIncentiveSummary(periodMonth?: string): Promise<IncentiveSummary> {
  const pool = await getPool();

  const periodFilter = periodMonth ? 'WHERE period_month = @periodMonth' : '';
  const withPeriod = <T extends sql.Request>(request: T): T => {
    if (periodMonth) request.input('periodMonth', sql.VarChar(7), periodMonth);
    return request;
  };

  // Run the three aggregations in parallel — they are independent reads at
  // different grains (per-person, per-type, grand totals) and all apply the
  // same optional periodMonth filter via withPeriod().
  const [byPersonResult, byTypeResult, totalsResult] = await Promise.all([
    withPeriod(pool.request()).query(`
      SELECT driver_name, user_id,
             SUM(amount) AS total, COUNT(*) AS cnt
      FROM fc_incentives
      ${periodFilter}
      GROUP BY driver_name, user_id
      ORDER BY total DESC
    `),
    withPeriod(pool.request()).query(`
      SELECT job_type, SUM(amount) AS total, COUNT(*) AS cnt
      FROM fc_incentives
      ${periodFilter}
      GROUP BY job_type
      ORDER BY total DESC
    `),
    withPeriod(pool.request()).query(`
      SELECT
        ISNULL(SUM(amount), 0) AS total,
        COUNT(*) AS cnt,
        ISNULL(SUM(CASE WHEN status = 'PENDING' THEN amount ELSE 0 END), 0) AS pending,
        ISNULL(SUM(CASE WHEN status = 'APPROVED' THEN amount ELSE 0 END), 0) AS approved,
        ISNULL(SUM(CASE WHEN status = 'PAID' THEN amount ELSE 0 END), 0) AS paid
      FROM fc_incentives
      ${periodFilter}
    `),
  ]);

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const byPerson: IncentivePersonSummary[] = byPersonResult.recordset.map((row: any) => ({
    name: row.driver_name,
    userId: row.user_id ?? undefined,
    total: Number(row.total),
    count: Number(row.cnt),
  }));

  const byType: IncentiveTypeSummary[] = byTypeResult.recordset.map((row: any) => ({
    jobType: row.job_type,
    total: Number(row.total),
    count: Number(row.cnt),
  }));

  const t: any = totalsResult.recordset[0] ?? {};
  /* eslint-enable @typescript-eslint/no-explicit-any */

  return {
    byPerson,
    byType,
    totals: {
      total: Number(t.total ?? 0),
      count: Number(t.cnt ?? 0),
      pending: Number(t.pending ?? 0),
      approved: Number(t.approved ?? 0),
      paid: Number(t.paid ?? 0),
    },
  };
}

/** PENDING → APPROVED. */
export async function approveIncentive(id: string, approverUserId: number): Promise<void> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.NVarChar(100), id)
    .input('approver', sql.Int, approverUserId)
    .query(`
      UPDATE fc_incentives
      SET status = 'APPROVED', approved_by_user_id = @approver, approved_at = SYSDATETIME()
      WHERE id = @id AND status = 'PENDING';
    `);
  if (result.rowsAffected[0] === 0) {
    throw new Error('Incentive not found or not in a valid state');
  }
}

/**
 * → REJECTED. The reason is stored in the existing `notes` column (there is no
 * dedicated rejection-reason column on fc_incentives).
 */
export async function rejectIncentive(
  id: string,
  approverUserId: number,
  reason?: string,
): Promise<void> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.NVarChar(100), id)
    .input('approver', sql.Int, approverUserId)
    .input('reason', sql.NVarChar(500), reason ?? null)
    .query(`
      UPDATE fc_incentives
      SET status = 'REJECTED', approved_by_user_id = @approver, approved_at = SYSDATETIME(),
          notes = COALESCE(@reason, notes)
      WHERE id = @id AND status = 'PENDING';
    `);
  if (result.rowsAffected[0] === 0) {
    throw new Error('Incentive not found or not in a valid state');
  }
}

/** APPROVED → PAID. */
export async function markIncentivePaid(id: string, approverUserId: number): Promise<void> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.NVarChar(100), id)
    .input('approver', sql.Int, approverUserId)
    .query(`
      UPDATE fc_incentives
      SET status = 'PAID', paid_at = SYSDATETIME(), approved_by_user_id = @approver
      WHERE id = @id AND status = 'APPROVED';
    `);
  if (result.rowsAffected[0] === 0) {
    throw new Error('Incentive not found or not in a valid state');
  }
}
