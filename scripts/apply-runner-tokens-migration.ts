/**
 * One-shot: apply fc_runner_tokens migration against MSSQL.
 * Idempotent — guards each object with IF OBJECT_ID / COL_LENGTH.
 *
 * Usage: npx tsx scripts/apply-runner-tokens-migration.ts
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';

const DDL = `
IF OBJECT_ID('fc_runner_tokens', 'U') IS NULL
BEGIN
  CREATE TABLE fc_runner_tokens (
    token         VARCHAR(64) NOT NULL PRIMARY KEY,
    job_id        NVARCHAR(100) NOT NULL,
    runner_name   NVARCHAR(255),
    runner_phone  VARCHAR(32),
    pin_hash      VARCHAR(200) NOT NULL,
    created_by    INT,
    created_at    DATETIME2 NOT NULL CONSTRAINT df_runner_tokens_created_at DEFAULT SYSUTCDATETIME(),
    expires_at    DATETIME2 NOT NULL,
    revoked_at    DATETIME2,
    submissions   INT NOT NULL CONSTRAINT df_runner_tokens_submissions DEFAULT 0,
    CONSTRAINT fk_runner_tokens_job FOREIGN KEY (job_id) REFERENCES fc_detailing_jobs(id) ON DELETE CASCADE
  );
  CREATE INDEX ix_runner_tokens_job ON fc_runner_tokens(job_id);
  CREATE INDEX ix_runner_tokens_expires ON fc_runner_tokens(expires_at);
END;

IF OBJECT_ID('fc_runner_token_events', 'U') IS NULL
BEGIN
  CREATE TABLE fc_runner_token_events (
    id          INT IDENTITY(1,1) PRIMARY KEY,
    token       VARCHAR(64) NOT NULL,
    event_type  VARCHAR(30) NOT NULL,
    status      VARCHAR(30),
    remarks     NVARCHAR(500),
    photo_url   NVARCHAR(MAX),
    ip          VARCHAR(64),
    user_agent  NVARCHAR(255),
    created_at  DATETIME2 NOT NULL CONSTRAINT df_runner_token_events_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT fk_runner_events_token FOREIGN KEY (token) REFERENCES fc_runner_tokens(token) ON DELETE CASCADE
  );
  CREATE INDEX ix_runner_events_token ON fc_runner_token_events(token);
  CREATE INDEX ix_runner_events_created ON fc_runner_token_events(created_at);
END;

IF COL_LENGTH('fc_detailing_jobs', 'runner_status') IS NULL
  ALTER TABLE fc_detailing_jobs ADD runner_status VARCHAR(30);

IF COL_LENGTH('fc_detailing_jobs', 'runner_arrival_at') IS NULL
  ALTER TABLE fc_detailing_jobs ADD runner_arrival_at DATETIME2;

IF COL_LENGTH('fc_detailing_jobs', 'runner_remarks') IS NULL
  ALTER TABLE fc_detailing_jobs ADD runner_remarks NVARCHAR(500);
`;

async function main() {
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
    WHERE TABLE_NAME IN ('fc_runner_tokens', 'fc_runner_token_events')
    ORDER BY TABLE_NAME
  `);
  console.log('Tables:');
  for (const r of check.recordset) console.log(`  - ${r.TABLE_NAME}`);
  if (check.recordset.length !== 2) {
    console.error(`Expected 2 tables, found ${check.recordset.length}`);
    process.exit(1);
  }

  const cols = await pool.request().query(`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = 'fc_detailing_jobs'
      AND COLUMN_NAME IN ('runner_status','runner_arrival_at','runner_remarks')
    ORDER BY COLUMN_NAME
  `);
  console.log('fc_detailing_jobs runner_* cols:');
  for (const r of cols.recordset) console.log(`  - ${r.COLUMN_NAME}`);

  await pool.close();
  console.log('Done');
}

main().catch((e) => { console.error(e); process.exit(1); });
