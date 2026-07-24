/**
 * P0 data-integrity migration (AWAITING SIGN-OFF — do not run without it):
 *
 * 1. Money precision — the repo convention is DECIMAL(12,2) SGD everywhere.
 *    Two Prisma-managed columns were FLOAT:
 *      workshop_jobs.quotation_amount  → DECIMAL(12,2)
 *      fc_incentives.amount            → DECIMAL(12,2)
 *    (schema.prisma updated in the same commit; run `npm run prisma:generate`
 *    after this migration.)
 *
 * 2. Database-level invariants (application validation alone is insufficient):
 *      - one CURRENT status row per vehicle (filtered unique index)
 *      - non-negative money amounts (CHECK constraints)
 *      - unique mobile idempotency identifiers (filtered unique indexes)
 *
 * Idempotent — every step guards with IF NOT EXISTS / sys catalog checks.
 * Run: npx tsx scripts/migrate-money-decimal-and-invariants.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  // ── 1. FLOAT → DECIMAL(12,2) ─────────────────────────────────────────────
  for (const { table, col } of [
    { table: 'workshop_jobs', col: 'quotation_amount' },
    { table: 'fc_incentives', col: 'amount' },
  ]) {
    const t = await pool.request().query(
      `SELECT c.name, ty.name AS type_name
       FROM sys.columns c
       JOIN sys.types ty ON ty.user_type_id = c.user_type_id
       WHERE c.object_id = OBJECT_ID('${table}') AND c.name = '${col}'`,
    );
    const typeName = t.recordset[0]?.type_name as string | undefined;
    if (!typeName) {
      console.log(`• ${table}.${col} not found — skip`);
      continue;
    }
    if (typeName === 'decimal') {
      console.log(`• ${table}.${col} already DECIMAL — skip`);
      continue;
    }
    // Guard: refuse silently-lossy conversion (values beyond 2dp get rounded).
    const lossy = await pool.request().query(
      `SELECT COUNT(*) AS cnt FROM ${table} WHERE ${col} IS NOT NULL AND ${col} <> ROUND(${col}, 2)`,
    );
    const cnt = Number(lossy.recordset[0]?.cnt ?? 0);
    if (cnt > 0) {
      console.log(`! ${table}.${col}: ${cnt} row(s) carry >2dp float noise — they will be ROUNDED to 2dp.`);
    }
    const nullable = ['fc_incentives'].includes(table) ? 'NOT NULL' : 'NULL';
    await pool.request().query(`ALTER TABLE ${table} ALTER COLUMN ${col} DECIMAL(12,2) ${nullable}`);
    console.log(`✓ ${table}.${col} FLOAT → DECIMAL(12,2)`);
  }

  // ── 2a. One current status per vehicle ───────────────────────────────────
  const hasCurrentCol = await pool.request().query(
    `SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('vehicle_statuses') AND name = 'is_current'`,
  );
  if (hasCurrentCol.recordset.length > 0) {
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_vehicle_statuses_current' AND object_id = OBJECT_ID('vehicle_statuses'))
        CREATE UNIQUE INDEX UX_vehicle_statuses_current
          ON vehicle_statuses(vehicle_id) WHERE is_current = 1;
    `);
    console.log('✓ UX_vehicle_statuses_current (one current status per vehicle)');
  } else {
    // Schema variant without is_current: current = ended_at IS NULL.
    const hasEndedAt = await pool.request().query(
      `SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('vehicle_statuses') AND name = 'ended_at'`,
    );
    if (hasEndedAt.recordset.length > 0) {
      await pool.request().query(`
        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_vehicle_statuses_open' AND object_id = OBJECT_ID('vehicle_statuses'))
          CREATE UNIQUE INDEX UX_vehicle_statuses_open
            ON vehicle_statuses(vehicle_id) WHERE ended_at IS NULL;
      `);
      console.log('✓ UX_vehicle_statuses_open (one open status per vehicle)');
    } else {
      console.log('! vehicle_statuses has neither is_current nor ended_at — inspect schema before adding the invariant');
    }
  }

  // ── 2b. Non-negative money ───────────────────────────────────────────────
  for (const { table, col, name } of [
    { table: 'workshop_jobs', col: 'quotation_amount', name: 'CK_workshop_jobs_quotation_amount_nonneg' },
    { table: 'fc_incentives', col: 'amount', name: 'CK_fc_incentives_amount_nonneg' },
  ]) {
    await pool.request().query(`
      IF OBJECT_ID('${table}') IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = '${name}')
        ALTER TABLE ${table} WITH NOCHECK
          ADD CONSTRAINT ${name} CHECK (${col} IS NULL OR ${col} >= 0);
    `);
    console.log(`✓ ${name}`);
  }

  // ── 2c. Mobile idempotency uniqueness ────────────────────────────────────
  const reportCol = await pool.request().query(
    `SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('fc_breakdown_reports') AND name = 'client_report_id'`,
  );
  if (reportCol.recordset.length > 0) {
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_fc_breakdown_reports_client_id' AND object_id = OBJECT_ID('fc_breakdown_reports'))
        CREATE UNIQUE INDEX UX_fc_breakdown_reports_client_id
          ON fc_breakdown_reports(client_report_id) WHERE client_report_id IS NOT NULL;
    `);
    console.log('✓ UX_fc_breakdown_reports_client_id');
  } else {
    console.log('• fc_breakdown_reports.client_report_id not found — skip');
  }
  const claimCols = await pool.request().query(
    `SELECT COUNT(*) AS cnt FROM sys.columns
     WHERE object_id = OBJECT_ID('fc_mobile_claims') AND name IN ('mobile_user_id', 'client_claim_id')`,
  );
  if (Number(claimCols.recordset[0]?.cnt ?? 0) === 2) {
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_fc_mobile_claims_client_id' AND object_id = OBJECT_ID('fc_mobile_claims'))
        CREATE UNIQUE INDEX UX_fc_mobile_claims_client_id
          ON fc_mobile_claims(mobile_user_id, client_claim_id) WHERE client_claim_id IS NOT NULL;
    `);
    console.log('✓ UX_fc_mobile_claims_client_id');
  } else {
    console.log('• fc_mobile_claims idempotency columns not found — skip');
  }

  console.log('Done. Run `npm run prisma:generate` and redeploy.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
