/**
 * Module F (Claims/Billing/Incentives) — Layer 0, F3.
 *
 * Creates the incentive-rule catalogue (data-driven replacement for the
 * hard-coded RATES map in src/server/incentives.ts) and extends the existing
 * fc_incentives table with the columns the new workflow needs:
 *   - fc_incentive_rules        one row per (job_type, role); ANY = default rate
 *   - fc_incentives.{role, source_ref, period_month, approved_by_user_id,
 *                    approved_at, user_id}  (idempotent column adds)
 *   - UX_fc_inc_jobonce         filtered unique index: at most one incentive row
 *                               per job_id (NULL job_ids excluded)
 *
 * SEED: the current RATES map is mirrored into fc_incentive_rules as role='ANY'
 * rows so day-one behaviour is preserved exactly. Insert-if-absent.
 *
 * MONEY CONVENTION: DECIMAL(12,2) SGD everywhere — never integer cents.
 *
 * Idempotent — every CREATE / column add / seed row is guarded, so re-running
 * is safe.
 *
 * Run: npx tsx scripts/migrate-incentive-rules.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';
import type { ConnectionPool } from 'mssql';

/**
 * Mirror of the RATES map in src/server/incentives.ts (SGD). Kept inline so the
 * migration has no runtime dependency on the server module; values MUST match
 * src/server/incentives.ts so seeded day-one behaviour equals the legacy code.
 */
const RATES: Record<string, number> = {
  OPEN_RENTAL: 8,
  CLOSE_RENTAL: 8,
  REPLACEMENT_DELIVERY: 10,
  WORKSHOP_SEND: 6,
  COLLECTION: 6,
  DELIVERY: 6,
  EXCHANGE: 10,
  BREAKDOWN_RESPONSE: 15,
  RECOVERY: 20,
  SERVICING: 5,
  LTA_INSPECTION: 5,
  WASH: 3,
  DETAILING: 5,
  QC_INSPECTION: 4,
  AD_HOC: 5,
  TEST_DRIVE: 5,
};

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

/** Insert one rule row if (job_type, role) is absent. Returns true if inserted. */
async function ensureRule(
  pool: ConnectionPool,
  jobType: string,
  role: string,
  amount: number,
): Promise<boolean> {
  const existing = await pool
    .request()
    .input('jobType', sql.VarChar(40), jobType)
    .input('role', sql.VarChar(40), role)
    .query(
      'SELECT 1 FROM fc_incentive_rules WHERE job_type = @jobType AND role = @role',
    );
  if (existing.recordset.length > 0) return false;
  await pool
    .request()
    .input('jobType', sql.VarChar(40), jobType)
    .input('role', sql.VarChar(40), role)
    .input('amount', sql.Decimal(12, 2), amount)
    .input('label', sql.NVarChar(120), null)
    .query(`
      INSERT INTO fc_incentive_rules (job_type, role, amount, label, active)
      VALUES (@jobType, @role, @amount, @label, 1)
    `);
  return true;
}

async function main(): Promise<void> {
  const pool = await getPool();

  // ── fc_incentive_rules ──────────────────────────────────────────────────────
  await createTable(
    pool,
    'fc_incentive_rules',
    `CREATE TABLE fc_incentive_rules (
       id INT IDENTITY(1,1) PRIMARY KEY,
       job_type VARCHAR(40) NOT NULL,
       role VARCHAR(40) NOT NULL DEFAULT 'ANY',
       amount DECIMAL(12,2) NOT NULL,
       label NVARCHAR(120) NULL,
       active BIT NOT NULL DEFAULT 1,
       updated_by_user_id INT NULL,
       updated_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
       created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
       CONSTRAINT UQ_fc_inc_rule UNIQUE (job_type, role)
     )`,
  );
  await createIndex(
    pool,
    'IX_fc_inc_rules_active',
    `CREATE INDEX IX_fc_inc_rules_active ON fc_incentive_rules (active, job_type)`,
  );

  // ── Extend fc_incentives ────────────────────────────────────────────────────
  // job_type and paid_at already exist per Prisma — guarded so they no-op.
  await addColumn(
    pool,
    'fc_incentives',
    'role',
    `ALTER TABLE fc_incentives ADD role VARCHAR(40) NULL`,
  );
  await addColumn(
    pool,
    'fc_incentives',
    'source_ref',
    `ALTER TABLE fc_incentives ADD source_ref NVARCHAR(100) NULL`,
  );
  await addColumn(
    pool,
    'fc_incentives',
    'period_month',
    `ALTER TABLE fc_incentives ADD period_month VARCHAR(7) NULL`,
  );
  await addColumn(
    pool,
    'fc_incentives',
    'approved_by_user_id',
    `ALTER TABLE fc_incentives ADD approved_by_user_id INT NULL`,
  );
  await addColumn(
    pool,
    'fc_incentives',
    'approved_at',
    `ALTER TABLE fc_incentives ADD approved_at DATETIME2 NULL`,
  );
  await addColumn(
    pool,
    'fc_incentives',
    'user_id',
    `ALTER TABLE fc_incentives ADD user_id INT NULL`,
  );

  // ── Filtered unique: at most one incentive per job_id ───────────────────────
  await createIndex(
    pool,
    'UX_fc_inc_jobonce',
    `CREATE UNIQUE INDEX UX_fc_inc_jobonce
       ON fc_incentives (job_id)
       WHERE job_id IS NOT NULL`,
  );

  // ── Seed default (role='ANY') rules from the RATES map ──────────────────────
  let seeded = 0;
  for (const [jobType, amount] of Object.entries(RATES)) {
    if (await ensureRule(pool, jobType, 'ANY', amount)) seeded += 1;
  }

  console.info('──────────────────────────────────────────────');
  console.info(`rule rows seeded (new): ${seeded} of ${Object.keys(RATES).length}`);
  console.info('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
