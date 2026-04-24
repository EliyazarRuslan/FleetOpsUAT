/**
 * Apply breakdown runner migration.
 * Extends fc_runner_tokens + fc_runner_submissions to support BREAKDOWN jobs
 * in addition to DETAILING jobs. Adds fc_breakdown_submissions table and
 * seq_crbd_job_ref sequence for CRBD job refs.
 *
 * Idempotent — safe to run multiple times.
 *
 * Usage: npx tsx scripts/apply-breakdown-runner.ts
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';

const STEPS: Array<{ name: string; sql: string }> = [
  {
    name: 'Add job_type column to fc_runner_tokens',
    sql: `
      IF COL_LENGTH('fc_runner_tokens', 'job_type') IS NULL
        ALTER TABLE fc_runner_tokens ADD job_type VARCHAR(20) NULL;
    `,
  },
  {
    name: 'Backfill job_type = DETAILING',
    sql: `UPDATE fc_runner_tokens SET job_type = 'DETAILING' WHERE job_type IS NULL;`,
  },
  {
    name: 'Drop FK fk_runner_tokens_job',
    sql: `
      IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_runner_tokens_job')
        ALTER TABLE fc_runner_tokens DROP CONSTRAINT fk_runner_tokens_job;
    `,
  },
  {
    name: 'Drop FK fk_rs_job',
    sql: `
      IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_rs_job')
        ALTER TABLE fc_runner_submissions DROP CONSTRAINT fk_rs_job;
    `,
  },
  {
    name: 'Create sequence seq_crbd_job_ref',
    sql: `
      IF NOT EXISTS (SELECT 1 FROM sys.sequences WHERE name = 'seq_crbd_job_ref')
        CREATE SEQUENCE seq_crbd_job_ref AS INT START WITH 1 INCREMENT BY 1;
    `,
  },
  {
    name: 'Create fc_breakdown_submissions table',
    sql: `
      IF OBJECT_ID('fc_breakdown_submissions', 'U') IS NULL
      BEGIN
        CREATE TABLE fc_breakdown_submissions (
          id                 INT IDENTITY(1,1) PRIMARY KEY,
          token              VARCHAR(64) NOT NULL,
          breakdown_id       NVARCHAR(100) NOT NULL,
          activation_date    DATE,
          activation_time    VARCHAR(5),
          call_taken_by      NVARCHAR(200),
          job_type           VARCHAR(20),
          location           NVARCHAR(500),
          breakdown_details  NVARCHAR(2000),
          remarks            NVARCHAR(1000),
          vehicle_number     VARCHAR(50),
          vehicle_model      NVARCHAR(200),
          company            NVARCHAR(255),
          caller_name        NVARCHAR(200),
          caller_hp          VARCHAR(50),
          needs_replacement  BIT,
          workshop           NVARCHAR(255),
          accident_to        NVARCHAR(255),
          towing_vendor      NVARCHAR(255),
          tow_phone          VARCHAR(50),
          ccr_email          VARCHAR(255),
          approval_status    VARCHAR(20) NOT NULL CONSTRAINT df_bs_approval DEFAULT 'PENDING',
          approved_by        INT,
          approved_at        DATETIME2,
          rejection_reason   NVARCHAR(500),
          submitted_at       DATETIME2 NOT NULL CONSTRAINT df_bs_submitted DEFAULT SYSUTCDATETIME(),
          CONSTRAINT fk_bs_token FOREIGN KEY (token) REFERENCES fc_runner_tokens(token) ON DELETE CASCADE,
          CONSTRAINT uq_bs_breakdown UNIQUE (breakdown_id)
        );
        CREATE INDEX ix_bs_approval ON fc_breakdown_submissions(approval_status);
        CREATE INDEX ix_bs_breakdown ON fc_breakdown_submissions(breakdown_id);
      END;
    `,
  },
  {
    name: 'Add breakdown_submission_id column to fc_runner_submission_photos',
    sql: `
      IF COL_LENGTH('fc_runner_submission_photos', 'breakdown_submission_id') IS NULL
        ALTER TABLE fc_runner_submission_photos ADD breakdown_submission_id INT NULL;
    `,
  },
  {
    name: 'Create index ix_rsp_breakdown_sub',
    sql: `
      IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = 'ix_rsp_breakdown_sub' AND object_id = OBJECT_ID('fc_runner_submission_photos')
      )
        EXEC('CREATE INDEX ix_rsp_breakdown_sub ON fc_runner_submission_photos(breakdown_submission_id)');
    `,
  },
  {
    name: 'Add FK fk_rsp_breakdown_sub',
    sql: `
      IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_rsp_breakdown_sub')
        ALTER TABLE fc_runner_submission_photos
          ADD CONSTRAINT fk_rsp_breakdown_sub FOREIGN KEY (breakdown_submission_id)
              REFERENCES fc_breakdown_submissions(id);
    `,
  },
  {
    name: 'Relax submission_id to NULL on fc_runner_submission_photos',
    sql: `
      IF EXISTS (
        SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME = 'fc_runner_submission_photos'
          AND COLUMN_NAME = 'submission_id'
          AND IS_NULLABLE = 'NO'
      )
        ALTER TABLE fc_runner_submission_photos ALTER COLUMN submission_id INT NULL;
    `,
  },
];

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
    for (const step of STEPS) {
      await pool.request().batch(step.sql);
      console.log(`  ok: ${step.name}`);
    }
    console.log('Migration applied');
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  }

  // Verification
  const tables = await pool.request().query<{ TABLE_NAME: string }>(`
    SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_NAME = 'fc_breakdown_submissions'
  `);
  console.log(`fc_breakdown_submissions: ${tables.recordset.length > 0 ? 'exists' : 'MISSING'}`);

  const seq = await pool.request().query<{ name: string }>(`
    SELECT name FROM sys.sequences WHERE name = 'seq_crbd_job_ref'
  `);
  console.log(`seq_crbd_job_ref: ${seq.recordset.length > 0 ? 'exists' : 'MISSING'}`);

  const jobTypeCol = await pool.request().query<{ COLUMN_NAME: string }>(`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = 'fc_runner_tokens' AND COLUMN_NAME = 'job_type'
  `);
  console.log(`fc_runner_tokens.job_type: ${jobTypeCol.recordset.length > 0 ? 'exists' : 'MISSING'}`);

  const fkCheck = await pool.request().query<{ name: string }>(`
    SELECT name FROM sys.foreign_keys
    WHERE name IN ('fk_runner_tokens_job', 'fk_rs_job')
  `);
  const fkStillPresent = fkCheck.recordset.map((r) => r.name);
  console.log(
    `Dropped FKs verified: fk_runner_tokens_job=${
      fkStillPresent.includes('fk_runner_tokens_job') ? 'STILL PRESENT!' : 'dropped'
    }, fk_rs_job=${fkStillPresent.includes('fk_rs_job') ? 'STILL PRESENT!' : 'dropped'}`,
  );

  const photoCol = await pool.request().query<{ COLUMN_NAME: string; IS_NULLABLE: string }>(`
    SELECT COLUMN_NAME, IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = 'fc_runner_submission_photos'
      AND COLUMN_NAME IN ('breakdown_submission_id', 'submission_id')
  `);
  for (const r of photoCol.recordset) {
    console.log(`fc_runner_submission_photos.${r.COLUMN_NAME}: nullable=${r.IS_NULLABLE}`);
  }

  await pool.close();
  console.log('Done');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
