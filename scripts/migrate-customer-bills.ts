/**
 * Module F (Claims/Billing/Incentives) — Layer 0, F2.
 *
 * Creates the customer-bill aggregate tables. A bill is the billable document
 * raised against a customer; its lines may originate from a claim, a charge, or
 * be entered ad-hoc:
 *   - fc_customer_bills        the bill header + approval/payment lifecycle
 *   - fc_customer_bill_lines   one row per billable line (CLAIM | CHARGE | ADHOC)
 *
 * MONEY CONVENTION: DECIMAL(12,2) SGD everywhere — never integer cents.
 * (Line quantity is DECIMAL(10,2) to allow fractional units.)
 *
 * Idempotent — every CREATE is guarded by INFORMATION_SCHEMA / sys.indexes
 * existence checks, so re-running is safe.
 *
 * Run: npx tsx scripts/migrate-customer-bills.ts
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

async function main(): Promise<void> {
  const pool = await getPool();

  // ── fc_customer_bills ───────────────────────────────────────────────────────
  await createTable(
    pool,
    'fc_customer_bills',
    `CREATE TABLE fc_customer_bills (
       id INT IDENTITY(1,1) PRIMARY KEY,
       bill_ref NVARCHAR(50) NOT NULL UNIQUE,
       customer_code NVARCHAR(50) NOT NULL,
       customer_name NVARCHAR(255) NOT NULL,
       status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
       subtotal DECIMAL(12,2) NOT NULL DEFAULT 0,
       tax_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
       total_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
       notes NVARCHAR(1000) NULL,
       created_by_user_id INT NOT NULL,
       submitted_at DATETIME2 NULL,
       approved_by_user_id INT NULL,
       approved_at DATETIME2 NULL,
       rejection_reason NVARCHAR(500) NULL,
       billed_at DATETIME2 NULL,
       paid_at DATETIME2 NULL,
       created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
       updated_at DATETIME2 NOT NULL DEFAULT SYSDATETIME()
     )`,
  );
  await createIndex(
    pool,
    'IX_fc_bills_status',
    `CREATE INDEX IX_fc_bills_status ON fc_customer_bills (status, created_at)`,
  );
  await createIndex(
    pool,
    'IX_fc_bills_customer',
    `CREATE INDEX IX_fc_bills_customer ON fc_customer_bills (customer_code)`,
  );

  // ── fc_customer_bill_lines ──────────────────────────────────────────────────
  await createTable(
    pool,
    'fc_customer_bill_lines',
    `CREATE TABLE fc_customer_bill_lines (
       id INT IDENTITY(1,1) PRIMARY KEY,
       bill_id INT NOT NULL,
       source_kind VARCHAR(20) NOT NULL DEFAULT 'ADHOC',
       claim_id NVARCHAR(100) NULL,
       charge_id NVARCHAR(100) NULL,
       description NVARCHAR(500) NOT NULL,
       quantity DECIMAL(10,2) NOT NULL DEFAULT 1,
       unit_price DECIMAL(12,2) NOT NULL,
       total_price DECIMAL(12,2) NOT NULL,
       sort_order INT NOT NULL DEFAULT 0,
       created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME()
     )`,
  );
  await createIndex(
    pool,
    'IX_fc_bill_lines_bill',
    `CREATE INDEX IX_fc_bill_lines_bill ON fc_customer_bill_lines (bill_id)`,
  );

  console.info('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
