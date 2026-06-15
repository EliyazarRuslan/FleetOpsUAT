/**
 * One-off migration: wire breakdown offline-photo re-linking via a shared
 * client_report_id. Mirrors the detailing-reports dedupe model so an offline
 * breakdown submission (report POST + photo POSTs queued separately) reconciles
 * correctly on reconnect.
 *
 * Changes (all idempotent):
 *   1. breakdown_reports.client_report_id        — add column if missing (the
 *      Prisma schema already declares it; this backfills DBs created earlier).
 *   2. breakdown_report_photos.client_report_id  — add column so a photo that
 *      arrives before its report can be stashed tagged-but-unattached.
 *   3. breakdown_report_photos.breakdown_report_id — drop NOT NULL so a pending
 *      (unattached) photo can land. Reconcile fills it in on report create.
 *   4. Helper indexes for the dedupe + reconcile lookups.
 *
 * Run: npx tsx scripts/migrate-breakdown-client-report-id.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function columnExists(
  pool: Awaited<ReturnType<typeof getPool>>,
  table: string,
  column: string,
): Promise<boolean> {
  const r = await pool
    .request()
    .input('t', table)
    .input('c', column)
    .query(
      `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = @t AND COLUMN_NAME = @c`,
    );
  return r.recordset.length > 0;
}

async function indexExists(
  pool: Awaited<ReturnType<typeof getPool>>,
  index: string,
  table: string,
): Promise<boolean> {
  const r = await pool
    .request()
    .input('i', index)
    .input('t', table)
    .query(
      `SELECT 1 FROM sys.indexes WHERE name = @i AND object_id = OBJECT_ID(@t)`,
    );
  return r.recordset.length > 0;
}

async function main() {
  const pool = await getPool();

  // 1. breakdown_reports.client_report_id
  if (!(await columnExists(pool, 'breakdown_reports', 'client_report_id'))) {
    await pool
      .request()
      .query(`ALTER TABLE breakdown_reports ADD client_report_id NVARCHAR(100) NULL`);
    console.log('✓ added breakdown_reports.client_report_id');
  } else {
    console.log('• breakdown_reports.client_report_id already exists — skip');
  }

  // 2. breakdown_report_photos.client_report_id
  if (!(await columnExists(pool, 'breakdown_report_photos', 'client_report_id'))) {
    await pool
      .request()
      .query(`ALTER TABLE breakdown_report_photos ADD client_report_id NVARCHAR(100) NULL`);
    console.log('✓ added breakdown_report_photos.client_report_id');
  } else {
    console.log('• breakdown_report_photos.client_report_id already exists — skip');
  }

  // 3. breakdown_report_photos.breakdown_report_id → NULLABLE
  const colMeta = await pool
    .request()
    .query<{ IS_NULLABLE: string }>(
      `SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_NAME = 'breakdown_report_photos' AND COLUMN_NAME = 'breakdown_report_id'`,
    );
  if (colMeta.recordset[0]?.IS_NULLABLE === 'NO') {
    await pool
      .request()
      .query(
        `ALTER TABLE breakdown_report_photos ALTER COLUMN breakdown_report_id NVARCHAR(100) NULL`,
      );
    console.log('✓ breakdown_report_photos.breakdown_report_id → NULLABLE');
  } else {
    console.log('• breakdown_report_photos.breakdown_report_id already nullable — skip');
  }

  // 4a. Index for report dedupe on (mobile_user_id, client_report_id).
  if (!(await indexExists(pool, 'idx_breakdown_reports_client', 'breakdown_reports'))) {
    await pool
      .request()
      .query(
        `CREATE INDEX idx_breakdown_reports_client ON breakdown_reports (mobile_user_id, client_report_id)`,
      );
    console.log('✓ created idx_breakdown_reports_client');
  } else {
    console.log('• idx_breakdown_reports_client already exists — skip');
  }

  // 4b. Index for the reconcile lookup of pending photos by client_report_id.
  if (
    !(await indexExists(
      pool,
      'idx_breakdown_report_photos_client',
      'breakdown_report_photos',
    ))
  ) {
    await pool
      .request()
      .query(
        `CREATE INDEX idx_breakdown_report_photos_client ON breakdown_report_photos (client_report_id)`,
      );
    console.log('✓ created idx_breakdown_report_photos_client');
  } else {
    console.log('• idx_breakdown_report_photos_client already exists — skip');
  }

  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
