/**
 * Apply fc_runner_submissions + photos + rates migration.
 * Idempotent — guards each object.
 *
 * Usage: npx tsx scripts/apply-runner-claim-migration.ts
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';

const DDL = `
IF OBJECT_ID('fc_runner_submissions', 'U') IS NULL
BEGIN
  CREATE TABLE fc_runner_submissions (
    id                        INT IDENTITY(1,1) PRIMARY KEY,
    token                     VARCHAR(64) NOT NULL,
    job_id                    NVARCHAR(100) NOT NULL,
    start_time                VARCHAR(5),
    end_time                  VARCHAR(5),
    num_details               INT,
    major_claim_tier          VARCHAR(20),
    major_claim_amount        DECIMAL(10,2),
    trip_allowance_total      DECIMAL(10,2),
    obu_number                VARCHAR(50),
    mileage                   INT,
    veh_expense_declared      BIT NOT NULL CONSTRAINT df_rs_veh_decl DEFAULT 0,
    veh_expense_amount        DECIMAL(10,2),
    veh_expense_remarks       NVARCHAR(1000),
    rpl_expense_declared      BIT NOT NULL CONSTRAINT df_rs_rpl_decl DEFAULT 0,
    rpl_expense_amount        DECIMAL(10,2),
    rpl_expense_remarks       NVARCHAR(1000),
    rpl_veh_location_final    VARCHAR(30),
    rpl_cleanliness           VARCHAR(20),
    ccr_email                 VARCHAR(255),
    approval_status           VARCHAR(20) NOT NULL CONSTRAINT df_rs_approval DEFAULT 'PENDING',
    approved_by               INT,
    approved_at               DATETIME2,
    rejection_reason          NVARCHAR(500),
    submitted_at              DATETIME2 NOT NULL CONSTRAINT df_rs_submitted DEFAULT SYSUTCDATETIME(),
    CONSTRAINT fk_rs_token FOREIGN KEY (token) REFERENCES fc_runner_tokens(token) ON DELETE CASCADE,
    CONSTRAINT fk_rs_job FOREIGN KEY (job_id) REFERENCES fc_detailing_jobs(id),
    CONSTRAINT uq_rs_job UNIQUE (job_id)
  );
  CREATE INDEX ix_rs_job ON fc_runner_submissions(job_id);
  CREATE INDEX ix_rs_approval ON fc_runner_submissions(approval_status);
  CREATE INDEX ix_rs_submitted ON fc_runner_submissions(submitted_at);
END;

IF OBJECT_ID('fc_runner_submission_photos', 'U') IS NULL
BEGIN
  CREATE TABLE fc_runner_submission_photos (
    id             INT IDENTITY(1,1) PRIMARY KEY,
    submission_id  INT NOT NULL,
    kind           VARCHAR(30) NOT NULL,
    storage_type   VARCHAR(20) NOT NULL,
    storage_path   NVARCHAR(1000) NOT NULL,
    mime_type      VARCHAR(50),
    size_bytes     INT,
    created_at     DATETIME2 NOT NULL CONSTRAINT df_rsp_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT fk_rsp_sub FOREIGN KEY (submission_id) REFERENCES fc_runner_submissions(id) ON DELETE CASCADE
  );
  CREATE INDEX ix_rsp_sub ON fc_runner_submission_photos(submission_id);
END;

IF OBJECT_ID('fc_runner_rates', 'U') IS NULL
BEGIN
  CREATE TABLE fc_runner_rates (
    id              INT IDENTITY(1,1) PRIMARY KEY,
    key_name        VARCHAR(50) NOT NULL,
    label           NVARCHAR(100),
    amount_sgd      DECIMAL(10,2) NOT NULL,
    active          BIT NOT NULL CONSTRAINT df_rr_active DEFAULT 1,
    effective_from  DATE NOT NULL CONSTRAINT df_rr_effective DEFAULT CAST(SYSUTCDATETIME() AS DATE),
    created_at      DATETIME2 NOT NULL CONSTRAINT df_rr_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT uq_rr_key UNIQUE (key_name)
  );
END;

IF NOT EXISTS (SELECT 1 FROM fc_runner_rates WHERE key_name = 'per_detail')
  INSERT INTO fc_runner_rates (key_name, label, amount_sgd) VALUES ('per_detail', N'Per Detail Rate', 2.00);
IF NOT EXISTS (SELECT 1 FROM fc_runner_rates WHERE key_name = 'major_tier_1')
  INSERT INTO fc_runner_rates (key_name, label, amount_sgd) VALUES ('major_tier_1', N'Major Job Tier 1', 12.00);
IF NOT EXISTS (SELECT 1 FROM fc_runner_rates WHERE key_name = 'major_tier_2')
  INSERT INTO fc_runner_rates (key_name, label, amount_sgd) VALUES ('major_tier_2', N'Major Job Tier 2', 25.00);
IF NOT EXISTS (SELECT 1 FROM fc_runner_rates WHERE key_name = 'major_tier_3')
  INSERT INTO fc_runner_rates (key_name, label, amount_sgd) VALUES ('major_tier_3', N'Major Job Tier 3', 40.00);

IF COL_LENGTH('fc_runner_tokens', 'runner_email') IS NULL
  ALTER TABLE fc_runner_tokens ADD runner_email VARCHAR(255);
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
    SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_NAME IN ('fc_runner_submissions','fc_runner_submission_photos','fc_runner_rates')
    ORDER BY TABLE_NAME
  `);
  console.log('Tables:');
  for (const r of check.recordset) console.log(`  - ${r.TABLE_NAME}`);

  const rates = await pool.request().query(`SELECT key_name, amount_sgd FROM fc_runner_rates ORDER BY key_name`);
  console.log('Rates:');
  for (const r of rates.recordset) console.log(`  - ${r.key_name}: $${r.amount_sgd}`);

  await pool.close();
  console.log('Done');
}

main().catch((e) => { console.error(e); process.exit(1); });
