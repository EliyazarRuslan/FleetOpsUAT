/**
 * One-off migration: missing performance indexes.
 *
 * Adds covering / filtered / sort-supporting indexes that back the hottest
 * list + dashboard queries (recent-first ordering, coordinator filtering,
 * open-breakdown triage, fleet servicing / LTA / AVP due-date scans).
 *
 * Idempotent — every CREATE is guarded by:
 *   1. table existence  (INFORMATION_SCHEMA.TABLES)
 *   2. every referenced column existing (INFORMATION_SCHEMA.COLUMNS)
 *   3. index existence  (sys.indexes scoped to the object)
 * so re-running is safe and a missing/renamed column logs a clear SKIP
 * instead of failing.
 *
 * No WITH(ONLINE=ON) — the target edition may not support online builds.
 *
 * Run: npx tsx scripts/migrate-perf-indexes.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';
import type { ConnectionPool } from 'mssql';

async function tableExists(pool: ConnectionPool, table: string): Promise<boolean> {
  const r = await pool
    .request()
    .input('t', sql.NVarChar(128), table)
    .query('SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = @t');
  return r.recordset.length > 0;
}

async function columnsExist(
  pool: ConnectionPool,
  table: string,
  columns: readonly string[],
): Promise<{ ok: boolean; missing: string[] }> {
  const r = await pool
    .request()
    .input('t', sql.NVarChar(128), table)
    .query('SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = @t');
  const present = new Set<string>(
    r.recordset.map((row: { COLUMN_NAME: string }) => row.COLUMN_NAME.toLowerCase()),
  );
  const missing = columns.filter((c) => !present.has(c.toLowerCase()));
  return { ok: missing.length === 0, missing };
}

async function indexExistsOnTable(
  pool: ConnectionPool,
  index: string,
  table: string,
): Promise<boolean> {
  const r = await pool
    .request()
    .input('i', sql.NVarChar(128), index)
    .input('t', sql.NVarChar(128), table)
    .query(
      'SELECT 1 FROM sys.indexes WHERE name = @i AND object_id = OBJECT_ID(@t)',
    );
  return r.recordset.length > 0;
}

/**
 * Create one index, guarding on table existence, every referenced column
 * existing, and the index not already existing. Returns the outcome so the
 * caller can build a final report.
 */
async function createIndex(
  pool: ConnectionPool,
  opts: {
    name: string;
    table: string;
    columns: readonly string[]; // every column referenced (key + included + filter)
    ddl: string;
  },
): Promise<'created' | 'skipped' | 'exists'> {
  const { name, table, columns, ddl } = opts;

  if (!(await tableExists(pool, table))) {
    console.log(`⊘ SKIP ${name} — table ${table} does not exist`);
    return 'skipped';
  }

  const cols = await columnsExist(pool, table, columns);
  if (!cols.ok) {
    console.log(
      `⊘ SKIP ${name} — ${table} missing column(s): ${cols.missing.join(', ')}`,
    );
    return 'skipped';
  }

  if (await indexExistsOnTable(pool, name, table)) {
    console.log(`• ${name} on ${table} already exists — skip`);
    return 'exists';
  }

  await pool.request().query(ddl);
  console.log(`✓ created ${name} on ${table}`);
  return 'created';
}

async function main(): Promise<void> {
  const pool = await getPool();
  const results: { name: string; outcome: string }[] = [];

  const run = async (opts: Parameters<typeof createIndex>[1]): Promise<void> => {
    const outcome = await createIndex(pool, opts);
    results.push({ name: opts.name, outcome });
  };

  // 1. jobs — recent-first ordering
  await run({
    name: 'ix_jobs_created_at',
    table: 'jobs',
    columns: ['created_at'],
    ddl: `CREATE INDEX ix_jobs_created_at ON jobs (created_at DESC)`,
  });

  // 2. jobs — coordinator filter + scheduled-start ordering
  await run({
    name: 'ix_jobs_coordinator_name',
    table: 'jobs',
    columns: ['coordinator_name', 'scheduled_start_at'],
    ddl: `CREATE INDEX ix_jobs_coordinator_name ON jobs (coordinator_name, scheduled_start_at)`,
  });

  // 3. fc_incentives — recent-first list, covering the list projection
  await run({
    name: 'ix_fc_incentives_created_at',
    table: 'fc_incentives',
    columns: ['created_at', 'driver_name', 'job_type', 'status', 'amount'],
    ddl: `CREATE INDEX ix_fc_incentives_created_at ON fc_incentives (created_at DESC)
            INCLUDE (driver_name, job_type, status, amount)`,
  });

  // 4. fc_customer_charges — recent-first list
  await run({
    name: 'ix_fc_customer_charges_created_at',
    table: 'fc_customer_charges',
    columns: ['created_at'],
    ddl: `CREATE INDEX ix_fc_customer_charges_created_at ON fc_customer_charges (created_at DESC)`,
  });

  // 5. fc_customer_bills — recent-first list
  await run({
    name: 'ix_fc_bills_created_at',
    table: 'fc_customer_bills',
    columns: ['created_at'],
    ddl: `CREATE INDEX ix_fc_bills_created_at ON fc_customer_bills (created_at DESC)`,
  });

  // 6. breakdown_cases — open-case triage (filtered)
  await run({
    name: 'ix_breakdown_cases_open_reported',
    table: 'breakdown_cases',
    columns: ['reported_at', 'status'],
    ddl: `CREATE INDEX ix_breakdown_cases_open_reported ON breakdown_cases (reported_at DESC)
            WHERE status = 'OPEN'`,
  });

  // 7. fc_lta_inspections — days-left due scan
  await run({
    name: 'ix_fc_lta_days_left',
    table: 'fc_lta_inspections',
    columns: ['days_left'],
    ddl: `CREATE INDEX ix_fc_lta_days_left ON fc_lta_inspections (days_left)`,
  });

  // 8. fc_avp_records — days-to-due scan
  await run({
    name: 'ix_fc_avp_days_to_due',
    table: 'fc_avp_records',
    columns: ['days_to_due'],
    ddl: `CREATE INDEX ix_fc_avp_days_to_due ON fc_avp_records (days_to_due)`,
  });

  // 9. fc_fleet_listing — servicing-overdue scan, covering the listing projection
  await run({
    name: 'ix_fc_fleet_listing_svc_overdue',
    table: 'fc_fleet_listing',
    columns: [
      'servicing_overdue',
      'vehicle_no',
      'model',
      'cce_customer',
      'servicing_days_to_due',
    ],
    ddl: `CREATE INDEX ix_fc_fleet_listing_svc_overdue ON fc_fleet_listing (servicing_overdue)
            INCLUDE (vehicle_no, model, cce_customer, servicing_days_to_due)`,
  });

  console.log('\n── summary ──');
  for (const r of results) {
    console.log(`  ${r.outcome.padEnd(8)} ${r.name}`);
  }
  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
