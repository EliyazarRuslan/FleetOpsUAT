/**
 * Module F (Claims/Billing/Incentives) — Layer 0, F1.
 *
 * Creates the customer-claim tables that capture claims raised by mobile
 * runners (and the web) for ERP / parking / petrol / damages, plus their
 * supporting photos, and extends fc_customer_charges with a back-reference to
 * the originating claim:
 *   - fc_customer_claims        one row per submitted claim
 *   - fc_customer_claim_photos  attachments (may arrive before the claim id is
 *                               minted, hence the nullable client_claim_id link)
 *   - fc_customer_charges.claim_id  (idempotent column add)
 *
 * MONEY CONVENTION: DECIMAL(12,2) SGD everywhere — never integer cents.
 *
 * Idempotent — every CREATE / column add is guarded by INFORMATION_SCHEMA /
 * sys.indexes existence checks, so re-running is safe.
 *
 * Run: npx tsx scripts/migrate-customer-claims.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';
import type { ConnectionPool } from 'mssql';

async function tableExists(pool: ConnectionPool, name: string): Promise<boolean> {
  const r = await pool
    .request()
    .input('name', sql.NVarChar(128), name)
    .query('SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = @name');
  return r.recordset.length > 0;
}

async function indexExists(pool: ConnectionPool, name: string): Promise<boolean> {
  const r = await pool
    .request()
    .input('name', sql.NVarChar(128), name)
    .query('SELECT 1 FROM sys.indexes WHERE name = @name');
  return r.recordset.length > 0;
}

async function columnExists(
  pool: ConnectionPool,
  table: string,
  column: string,
): Promise<boolean> {
  const r = await pool
    .request()
    .input('table', sql.NVarChar(128), table)
    .input('column', sql.NVarChar(128), column)
    .query(
      'SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = @table AND COLUMN_NAME = @column',
    );
  return r.recordset.length > 0;
}

async function createTable(pool: ConnectionPool, name: string, ddl: string): Promise<void> {
  if (await tableExists(pool, name)) {
    console.info(`• ${name} exists — skip`);
    return;
  }
  await pool.request().query(ddl);
  console.info(`✓ created ${name}`);
}

async function createIndex(pool: ConnectionPool, name: string, ddl: string): Promise<void> {
  if (await indexExists(pool, name)) {
    console.info(`• index ${name} exists — skip`);
    return;
  }
  await pool.request().query(ddl);
  console.info(`✓ created index ${name}`);
}

async function addColumn(
  pool: ConnectionPool,
  table: string,
  column: string,
  ddl: string,
): Promise<void> {
  if (await columnExists(pool, table, column)) {
    console.info(`• ${table}.${column} exists — skip`);
    return;
  }
  await pool.request().query(ddl);
  console.info(`✓ added ${table}.${column}`);
}

async function main(): Promise<void> {
  const pool = await getPool();

  // ── fc_customer_claims ──────────────────────────────────────────────────────
  await createTable(
    pool,
    'fc_customer_claims',
    `CREATE TABLE fc_customer_claims (
       id NVARCHAR(100) NOT NULL PRIMARY KEY,
       claim_ref NVARCHAR(50) NOT NULL UNIQUE,
       category VARCHAR(20) NOT NULL,
       amount DECIMAL(12,2) NOT NULL,
       description NVARCHAR(1000) NULL,
       status VARCHAR(20) NOT NULL DEFAULT 'SUBMITTED',
       mobile_user_id NVARCHAR(100) NULL,
       claimant_name NVARCHAR(255) NULL,
       claimant_email VARCHAR(255) NULL,
       vehicle_id NVARCHAR(100) NULL,
       job_id NVARCHAR(100) NULL,
       breakdown_id NVARCHAR(100) NULL,
       recovery_id INT NULL,
       customer_code NVARCHAR(50) NULL,
       customer_name NVARCHAR(255) NULL,
       client_claim_id NVARCHAR(100) NULL,
       source VARCHAR(20) NOT NULL DEFAULT 'MOBILE',
       reviewed_by_user_id INT NULL,
       reviewed_at DATETIME2 NULL,
       rejection_reason NVARCHAR(500) NULL,
       charge_id NVARCHAR(100) NULL,
       created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
       updated_at DATETIME2 NOT NULL DEFAULT SYSDATETIME()
     )`,
  );
  await createIndex(
    pool,
    'IX_fc_claims_status',
    `CREATE INDEX IX_fc_claims_status ON fc_customer_claims (status, created_at)`,
  );
  await createIndex(
    pool,
    'IX_fc_claims_mobileuser',
    `CREATE INDEX IX_fc_claims_mobileuser ON fc_customer_claims (mobile_user_id)`,
  );
  await createIndex(
    pool,
    'IX_fc_claims_job',
    `CREATE INDEX IX_fc_claims_job ON fc_customer_claims (job_id)`,
  );
  await createIndex(
    pool,
    'UX_fc_claims_client',
    `CREATE UNIQUE INDEX UX_fc_claims_client
       ON fc_customer_claims (mobile_user_id, client_claim_id)
       WHERE client_claim_id IS NOT NULL`,
  );

  // ── fc_customer_claim_photos ────────────────────────────────────────────────
  await createTable(
    pool,
    'fc_customer_claim_photos',
    `CREATE TABLE fc_customer_claim_photos (
       id INT IDENTITY(1,1) PRIMARY KEY,
       claim_id NVARCHAR(100) NULL,
       client_claim_id NVARCHAR(100) NULL,
       url NVARCHAR(500) NOT NULL,
       mime_type VARCHAR(50) NULL,
       size_bytes INT NULL,
       created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME()
     )`,
  );
  await createIndex(
    pool,
    'IX_fc_claim_photos_claim',
    `CREATE INDEX IX_fc_claim_photos_claim ON fc_customer_claim_photos (claim_id)`,
  );

  // ── fc_customer_charges.claim_id ────────────────────────────────────────────
  await addColumn(
    pool,
    'fc_customer_charges',
    'claim_id',
    `ALTER TABLE fc_customer_charges ADD claim_id NVARCHAR(100) NULL`,
  );

  console.info('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
