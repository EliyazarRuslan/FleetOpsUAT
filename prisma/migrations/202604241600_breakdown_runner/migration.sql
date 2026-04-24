-- Breakdown runner link support.
-- Extends fc_runner_tokens to carry either a DETAILING (fc_detailing_jobs.id) OR
-- a BREAKDOWN (breakdown_cases.id) via a single job_id column, gated by job_type.
-- Note: breakdown_cases.id is a CUID NVARCHAR(100) in this codebase (not INT as
-- originally scoped). The fc_runner_tokens.job_id column is already NVARCHAR(100)
-- so both flavours of id fit without a column type change.
--
-- Idempotent: safe to run repeatedly.

-- 1. Add job_type column to fc_runner_tokens and backfill existing rows.
IF COL_LENGTH('fc_runner_tokens', 'job_type') IS NULL
  ALTER TABLE fc_runner_tokens ADD job_type VARCHAR(20) NULL;

UPDATE fc_runner_tokens SET job_type = 'DETAILING' WHERE job_type IS NULL;

-- 2. Drop FK fc_runner_tokens.job_id -> fc_detailing_jobs(id) so we can store
--    breakdown ids too. Keep the index.
IF EXISTS (
  SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_runner_tokens_job'
)
  ALTER TABLE fc_runner_tokens DROP CONSTRAINT fk_runner_tokens_job;

-- 3. Drop FK fc_runner_submissions.job_id -> fc_detailing_jobs(id) (same reason).
IF EXISTS (
  SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_rs_job'
)
  ALTER TABLE fc_runner_submissions DROP CONSTRAINT fk_rs_job;

-- 4. Sequence for CRBD job refs.
IF NOT EXISTS (SELECT 1 FROM sys.sequences WHERE name = 'seq_crbd_job_ref')
  CREATE SEQUENCE seq_crbd_job_ref AS INT START WITH 1 INCREMENT BY 1;

-- 5. New table for breakdown runner submissions.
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

-- 6. Extend fc_runner_submission_photos so a photo row can point at either kind.
--    Add nullable breakdown_submission_id column + index.
--    Also relax submission_id from NOT NULL -> NULL (detailing rows keep their FK).
IF COL_LENGTH('fc_runner_submission_photos', 'breakdown_submission_id') IS NULL
  ALTER TABLE fc_runner_submission_photos ADD breakdown_submission_id INT NULL;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'ix_rsp_breakdown_sub' AND object_id = OBJECT_ID('fc_runner_submission_photos')
)
  EXEC('CREATE INDEX ix_rsp_breakdown_sub ON fc_runner_submission_photos(breakdown_submission_id)');

-- Add FK breakdown_submission_id -> fc_breakdown_submissions(id).
-- NOTE: no ON DELETE CASCADE — fc_runner_submission_photos already has a
-- cascading FK via submission_id -> fc_runner_submissions -> fc_runner_tokens,
-- and SQL Server rejects multiple cascade paths. Photo rows must be pruned
-- explicitly when a breakdown submission is deleted (rare path).
IF NOT EXISTS (
  SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_rsp_breakdown_sub'
)
  ALTER TABLE fc_runner_submission_photos
    ADD CONSTRAINT fk_rsp_breakdown_sub FOREIGN KEY (breakdown_submission_id)
        REFERENCES fc_breakdown_submissions(id);

-- Relax submission_id to NULL (so breakdown photos can omit it).
-- SQL Server: ALTER COLUMN keeps the FK in place as long as type matches.
IF EXISTS (
  SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_NAME = 'fc_runner_submission_photos'
    AND COLUMN_NAME = 'submission_id'
    AND IS_NULLABLE = 'NO'
)
  ALTER TABLE fc_runner_submission_photos ALTER COLUMN submission_id INT NULL;
