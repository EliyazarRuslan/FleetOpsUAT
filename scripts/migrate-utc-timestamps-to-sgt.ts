/**
 * One-off migration: standardize datetime storage on Singapore wall time.
 *
 * Context: both SQL Servers run on SGT clocks and ~170 write sites already use
 * GETDATE() (SGT wall time). ~70 sites used SYSUTCDATETIME() and ~29 columns
 * carried sysutcdatetime() defaults — those columns hold UTC instants, which
 * display 8h off now that the app reads datetimes as local time
 * (useUTC: false in src/lib/db.ts). This script:
 *
 *   1. Swaps every sysutcdatetime()/getutcdate() default constraint to GETDATE()
 *      (fc_runner_rates.effective_from keeps its date cast).
 *   2. Shifts historical UTC-stored rows +8h to SGT, column by column, for
 *      columns whose entire write history was UTC ("UTC-pure" columns).
 *
 * NOT shifted (mixed GETDATE/SYSUTCDATETIME history — rows indistinguishable):
 *   fc_vehicle_availability.created_at/updated_at, fc_fleet_listing.created_at/
 *   updated_at, vouchers.created_at/updated_at, fc_status_backup_20260716.
 *   Their writes are unified on GETDATE() going forward; old rows stay as-is.
 *
 * Prisma-managed tables (Vehicle, vehicle_statuses, …) are untouched — Prisma
 * serializes and reads its own DateTime columns symmetrically.
 *
 * Cutoff: rows with col >= cutoff are skipped — they were written AFTER the
 * code switched to GETDATE() and are already SGT. Any UTC-written value lags
 * real time by 8h, so every UTC row is strictly < the deploy moment. Pass the
 * timestamp when the GETDATE() code went live (SGT, ISO format).
 *
 * Idempotent + resumable: each (table, column) shift is recorded in
 * fc_migration_markers and skipped on re-run, so a crash mid-way cannot
 * double-shift completed columns.
 *
 * ⚠️  Run only with explicit sign-off. Take a DB backup first.
 *
 * Dry run (default — prints what would change, writes nothing):
 *   npx tsx scripts/migrate-utc-timestamps-to-sgt.ts --cutoff "2026-08-11T11:20:00"
 * Apply:
 *   npx tsx scripts/migrate-utc-timestamps-to-sgt.ts --cutoff "2026-08-11T11:20:00" --apply
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';

/** Columns whose full write history was UTC — safe to shift +8h below the cutoff. */
const SHIFT_COLUMNS: ReadonlyArray<readonly [table: string, column: string]> = [
  ['fc_accident_cases', 'repair_done_at'],
  ['fc_accident_cases', 'billed_at'],
  ['fc_accident_cases', 'mx_closed_at'],
  ['fc_breakdown_prefills', 'updated_at'],
  ['fc_breakdown_submissions', 'submitted_at'],
  ['fc_breakdown_submissions', 'approved_at'],
  ['fc_cron_settings', 'updated_at'],
  ['fc_detailing_job_moves', 'created_at'],
  ['fc_integration_messages', 'processed_at'],
  ['fc_location_pings', 'created_at'],
  ['fc_lta_inspection_documents', 'created_at'],
  ['fc_pool_categories', 'created_at'],
  ['fc_replacement_events', 'assigned_at'],
  ['fc_replacement_events', 'released_at'],
  ['fc_runner_rates', 'created_at'],
  ['fc_runner_submission_photos', 'created_at'],
  ['fc_runner_submissions', 'submitted_at'],
  ['fc_runner_submissions', 'approved_at'],
  ['fc_runner_token_events', 'created_at'],
  ['fc_runner_tokens', 'created_at'],
  ['fc_runner_tokens', 'expires_at'],
  ['fc_runner_tokens', 'revoked_at'],
  ['fc_salespersons', 'created_at'],
  ['fc_salespersons', 'updated_at'],
  ['fc_standby_vehicles', 'created_at'],
  ['fc_sync_state', 'created_at'],
  ['fc_sync_state', 'updated_at'],
  ['fc_sync_state', 'last_synced_at'],
  ['fc_user_preferences', 'updated_at'],
  ['fc_utilization_snapshots', 'created_at'],
  ['fc_vehicle_custody', 'created_at'],
  ['fc_vehicle_custody', 'in_at'],
  ['fc_vehicle_custody', 'out_at'],
  ['fc_vehicle_voucher_forms', 'created_at'],
  ['fc_vehicle_voucher_forms', 'updated_at'],
  ['fc_vehicle_voucher_forms', 'signed_at'],
  ['fc_vendors', 'created_at'],
  ['fc_vendors', 'updated_at'],
  ['rental_events', 'created_at'],
  ['users', 'last_activity_at'],
  ['workflow_config', 'updated_at'],
];

/** Tables intentionally excluded from constraint swaps and shifts. */
const SKIP_TABLES = new Set(['fc_status_backup_20260716']);

function parseArgs(): { cutoff: string; apply: boolean } {
  const args = process.argv.slice(2);
  const cutoffIdx = args.indexOf('--cutoff');
  const cutoff = cutoffIdx >= 0 ? args[cutoffIdx + 1] : '';
  if (!cutoff || Number.isNaN(Date.parse(cutoff))) {
    console.error('Required: --cutoff "<ISO datetime when GETDATE() code went live, SGT>"');
    process.exit(1);
  }
  return { cutoff, apply: args.includes('--apply') };
}

async function ensureMarkerTable(pool: sql.ConnectionPool): Promise<void> {
  await pool.request().query(`
    IF OBJECT_ID(N'fc_migration_markers', N'U') IS NULL
      CREATE TABLE fc_migration_markers (
        marker_key VARCHAR(200) NOT NULL PRIMARY KEY,
        applied_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        detail NVARCHAR(500) NULL
      );
  `);
}

async function hasMarker(pool: sql.ConnectionPool, key: string): Promise<boolean> {
  const r = await pool
    .request()
    .input('k', sql.VarChar(200), key)
    .query(`
      IF OBJECT_ID(N'fc_migration_markers', N'U') IS NOT NULL
        SELECT 1 AS x FROM fc_migration_markers WHERE marker_key = @k
    `);
  return (r.recordset?.length ?? 0) > 0;
}

async function setMarker(pool: sql.ConnectionPool, key: string, detail: string): Promise<void> {
  await pool
    .request()
    .input('k', sql.VarChar(200), key)
    .input('d', sql.NVarChar(500), detail)
    .query('INSERT INTO fc_migration_markers (marker_key, detail) VALUES (@k, @d)');
}

/** Swap every UTC default constraint to GETDATE() (dates keep their cast). */
async function swapDefaults(pool: sql.ConnectionPool, apply: boolean): Promise<void> {
  const constraints = await pool.request().query<{
    table_name: string;
    column_name: string;
    constraint_name: string;
    definition: string;
    is_date: boolean;
  }>(`
    SELECT t.name AS table_name, c.name AS column_name, dc.name AS constraint_name,
           dc.definition, CAST(CASE WHEN ty.name = 'date' THEN 1 ELSE 0 END AS BIT) AS is_date
    FROM sys.default_constraints dc
    JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id
    JOIN sys.types ty ON ty.user_type_id = c.user_type_id
    JOIN sys.tables t ON t.object_id = dc.parent_object_id
    WHERE dc.definition LIKE '%utc%'
    ORDER BY t.name, c.name
  `);

  for (const row of constraints.recordset) {
    if (SKIP_TABLES.has(row.table_name)) {
      console.log(`  [skip] ${row.table_name}.${row.column_name} — excluded table`);
      continue;
    }
    const newDefault = row.is_date ? 'CONVERT(date, GETDATE())' : 'GETDATE()';
    const label = `${row.table_name}.${row.column_name}: ${row.definition} → ${newDefault}`;
    if (!apply) {
      console.log(`  [dry] would swap default ${label}`);
      continue;
    }
    await pool.request().query(`
      ALTER TABLE [${row.table_name}] DROP CONSTRAINT [${row.constraint_name}];
      ALTER TABLE [${row.table_name}] ADD CONSTRAINT [${row.constraint_name}]
        DEFAULT ${newDefault} FOR [${row.column_name}];
    `);
    console.log(`  swapped default ${label}`);
  }
}

/** Shift one UTC-pure column's historical rows +8h. */
async function shiftColumn(
  pool: sql.ConnectionPool,
  table: string,
  column: string,
  cutoff: string,
  apply: boolean,
): Promise<void> {
  const markerKey = `utc2sgt:${table}.${column}`;
  if (await hasMarker(pool, markerKey)) {
    console.log(`  [done] ${table}.${column} — already migrated`);
    return;
  }

  const exists = await pool
    .request()
    .input('t', sql.VarChar(200), table)
    .input('c', sql.VarChar(200), column)
    .query(`
      SELECT 1 AS x FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_NAME = @t AND COLUMN_NAME = @c
    `);
  if (exists.recordset.length === 0) {
    console.log(`  [skip] ${table}.${column} — column not found`);
    return;
  }

  const count = await pool
    .request()
    .input('cutoff', sql.DateTime2, new Date(cutoff))
    .query(`SELECT COUNT(*) AS n FROM [${table}] WHERE [${column}] IS NOT NULL AND [${column}] < @cutoff`);
  const n = count.recordset[0].n as number;

  if (!apply) {
    console.log(`  [dry] would shift ${n} rows in ${table}.${column}`);
    return;
  }

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    await new sql.Request(tx)
      .input('cutoff', sql.DateTime2, new Date(cutoff))
      .query(`
        UPDATE [${table}] SET [${column}] = DATEADD(HOUR, 8, [${column}])
        WHERE [${column}] IS NOT NULL AND [${column}] < @cutoff
      `);
    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }
  await setMarker(pool, markerKey, `shifted ${n} rows (+8h, cutoff ${cutoff})`);
  console.log(`  shifted ${n} rows in ${table}.${column}`);
}

async function main() {
  const { cutoff, apply } = parseArgs();
  const pool = await getPool();

  console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'} — cutoff ${cutoff}\n`);
  if (apply) await ensureMarkerTable(pool);

  console.log('Phase 1 — default constraints → GETDATE():');
  await swapDefaults(pool, apply);

  console.log('\nPhase 2 — shift UTC-pure columns +8h:');
  for (const [table, column] of SHIFT_COLUMNS) {
    await shiftColumn(pool, table, column, cutoff, apply);
  }

  console.log(`\n${apply ? 'Migration complete.' : 'Dry run complete — re-run with --apply to execute.'}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
