/**
 * One-shot: apply fc_salespersons master table migration against MSSQL.
 * Idempotent — guarded by IF OBJECT_ID.
 *
 * Usage: npx tsx scripts/apply-salesperson-master.ts
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';

const DDL = `
IF OBJECT_ID('fc_salespersons', 'U') IS NULL
BEGIN
  CREATE TABLE fc_salespersons (
    id          INT IDENTITY(1,1) PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    active      BIT NOT NULL CONSTRAINT df_sp_active DEFAULT 1,
    created_at  DATETIME2 NOT NULL CONSTRAINT df_sp_created DEFAULT SYSUTCDATETIME(),
    updated_at  DATETIME2,
    CONSTRAINT uq_sp_name UNIQUE (name)
  );
  CREATE INDEX ix_sp_active ON fc_salespersons(active);
END;
`;

async function main(): Promise<void> {
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_SERVER || 'GBITR01V.goldbell.com.sg',
    port: parseInt(process.env.DB_PORT || '1433'),
    database: process.env.DB_NAME || 'GBCR_Platform',
    user: process.env.DB_USER || 'WriteUser',
    password: process.env.DB_PASSWORD || '',
    options: { encrypt: false, trustServerCertificate: true },
    requestTimeout: 60000,
    connectionTimeout: 30000,
  }).connect();

  console.log(`DB: ${process.env.DB_NAME} @ ${process.env.DB_SERVER}`);

  try {
    await pool.request().batch(DDL);
    console.log('Migration applied');
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  }

  const check = await pool.request().query(`
    SELECT TABLE_NAME
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_NAME = 'fc_salespersons'
  `);
  console.log('Tables:');
  for (const r of check.recordset) console.log(`  - ${r.TABLE_NAME}`);
  if (check.recordset.length !== 1) {
    console.error(`Expected 1 table, found ${check.recordset.length}`);
    process.exit(1);
  }

  const cols = await pool.request().query(`
    SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = 'fc_salespersons'
    ORDER BY ORDINAL_POSITION
  `);
  console.log('fc_salespersons columns:');
  for (const r of cols.recordset) {
    console.log(`  - ${r.COLUMN_NAME} (${r.DATA_TYPE}, nullable=${r.IS_NULLABLE})`);
  }

  await pool.close();
  console.log('Done');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
