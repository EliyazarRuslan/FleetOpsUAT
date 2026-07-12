/**
 * Module F (Claims/Billing/Incentives) — CR-01 backstop.
 *
 * Durable-index backstop for the double-billing fix in
 * `src/server/customerBills.ts` (`addLinesFromClaims`): the application-level
 * guard now refuses to attach a claim that already sits on a line of any
 * active (non-REJECTED/CANCELLED) bill, using an UPDLOCK-serialised
 * `NOT EXISTS` probe against `fc_customer_bill_lines` joined to
 * `fc_customer_bills`.
 *
 * WHY NO FILTERED *UNIQUE* INDEX ON claim_id:
 * The obvious backstop — `CREATE UNIQUE INDEX ... ON fc_customer_bill_lines
 * (claim_id) WHERE claim_id IS NOT NULL` — is TOO STRICT for the business
 * rule. Bill lines are never deleted when a bill is REJECTED or CANCELLED
 * (there is no line-removal path in `customerBills.ts`; rejection only flips
 * the header status), and a claim on a rejected bill legitimately gets
 * re-attached to a fresh bill. A plain filtered unique index would block that
 * legitimate re-bill with a duplicate-key error. SQL Server filtered indexes
 * cannot reference another table (the filter may only touch columns of the
 * indexed table), so "unique among lines of active bills" is not expressible
 * as an index here. Enforcing it durably would require an indexed view or a
 * trigger — deliberately out of scope for this backstop; the transactional
 * UPDLOCK + NOT EXISTS guard is the enforcement point.
 *
 * WHAT THIS SCRIPT DOES INSTEAD:
 * Creates a non-unique filtered index on `claim_id` so the guard's
 * `NOT EXISTS` probe (and any future claim→line lookups) are an index seek
 * rather than a scan of all bill lines.
 *
 * Idempotent — guarded by a sys.indexes existence check, safe to re-run.
 *
 * Run: npx tsx scripts/migrate-bill-line-claim-unique.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';
import type { ConnectionPool } from 'mssql';

async function indexExists(pool: ConnectionPool, name: string): Promise<boolean> {
  const r = await pool
    .request()
    .input('name', sql.NVarChar(128), name)
    .query('SELECT 1 FROM sys.indexes WHERE name = @name');
  return r.recordset.length > 0;
}

async function createIndex(pool: ConnectionPool, name: string, ddl: string): Promise<void> {
  if (await indexExists(pool, name)) {
    console.info(`• index ${name} exists — skip`);
    return;
  }
  await pool.request().query(ddl);
  console.info(`✓ created index ${name}`);
}

async function main(): Promise<void> {
  const pool = await getPool();

  // Non-unique on purpose — see header comment for why unique is too strict.
  await createIndex(
    pool,
    'IX_fc_bill_lines_claim',
    `CREATE INDEX IX_fc_bill_lines_claim
       ON fc_customer_bill_lines (claim_id)
       INCLUDE (bill_id)
       WHERE claim_id IS NOT NULL`,
  );

  console.info('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
