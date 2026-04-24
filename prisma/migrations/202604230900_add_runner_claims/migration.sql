-- Runner claim submissions — one completed claim per detailing job
CREATE TABLE fc_runner_submissions (
  id                        INT IDENTITY(1,1) PRIMARY KEY,
  token                     VARCHAR(64) NOT NULL,
  job_id                    NVARCHAR(100) NOT NULL,
  start_time                VARCHAR(5),           -- "HH:MM"
  end_time                  VARCHAR(5),
  num_details               INT,                  -- 0..10, rate applied server-side
  major_claim_tier          VARCHAR(20),          -- TIER_1 | TIER_2 | TIER_3 | NULL
  major_claim_amount        DECIMAL(10,2),        -- snapshot of rate at submit time
  trip_allowance_total      DECIMAL(10,2),        -- server-computed total
  obu_number                VARCHAR(50),
  mileage                   INT,
  veh_expense_declared      BIT NOT NULL CONSTRAINT df_rs_veh_decl DEFAULT 0,
  veh_expense_amount        DECIMAL(10,2),
  veh_expense_remarks       NVARCHAR(1000),
  rpl_expense_declared      BIT NOT NULL CONSTRAINT df_rs_rpl_decl DEFAULT 0,
  rpl_expense_amount        DECIMAL(10,2),
  rpl_expense_remarks       NVARCHAR(1000),
  rpl_veh_location_final    VARCHAR(30),          -- GOING_OUT | SPOTTISWOODE | RAEBURN
  rpl_cleanliness           VARCHAR(20),          -- NORMAL | EXCESSIVE
  ccr_email                 VARCHAR(255),         -- auto-pulled from FleetOps user
  approval_status           VARCHAR(20) NOT NULL CONSTRAINT df_rs_approval DEFAULT 'PENDING',
  approved_by               INT,                  -- users.id
  approved_at               DATETIME2,
  rejection_reason          NVARCHAR(500),
  submitted_at              DATETIME2 NOT NULL CONSTRAINT df_rs_submitted DEFAULT SYSUTCDATETIME(),
  CONSTRAINT fk_rs_token FOREIGN KEY (token) REFERENCES fc_runner_tokens(token) ON DELETE CASCADE,
  CONSTRAINT fk_rs_job FOREIGN KEY (job_id) REFERENCES fc_detailing_jobs(id),
  CONSTRAINT uq_rs_job UNIQUE (job_id)           -- submit-once per job
);
CREATE INDEX ix_rs_job ON fc_runner_submissions(job_id);
CREATE INDEX ix_rs_approval ON fc_runner_submissions(approval_status);
CREATE INDEX ix_rs_submitted ON fc_runner_submissions(submitted_at);

-- Photos — one row per uploaded file, linked to submission
CREATE TABLE fc_runner_submission_photos (
  id             INT IDENTITY(1,1) PRIMARY KEY,
  submission_id  INT NOT NULL,
  kind           VARCHAR(30) NOT NULL,     -- EXPENSE_VEH | EXPENSE_RPL | CHECKLIST_FRONT | CHECKLIST_BACK
  storage_type   VARCHAR(20) NOT NULL,     -- LOCAL | ONEDRIVE
  storage_path   NVARCHAR(1000) NOT NULL,  -- relative path (local) or OneDrive item path
  mime_type      VARCHAR(50),
  size_bytes     INT,
  created_at     DATETIME2 NOT NULL CONSTRAINT df_rsp_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT fk_rsp_sub FOREIGN KEY (submission_id) REFERENCES fc_runner_submissions(id) ON DELETE CASCADE
);
CREATE INDEX ix_rsp_sub ON fc_runner_submission_photos(submission_id);

-- Configurable runner rates (per_detail, major tiers)
CREATE TABLE fc_runner_rates (
  id              INT IDENTITY(1,1) PRIMARY KEY,
  key_name        VARCHAR(50) NOT NULL,      -- per_detail | major_tier_1 | major_tier_2 | major_tier_3
  label           NVARCHAR(100),
  amount_sgd      DECIMAL(10,2) NOT NULL,
  active          BIT NOT NULL CONSTRAINT df_rr_active DEFAULT 1,
  effective_from  DATE NOT NULL CONSTRAINT df_rr_effective DEFAULT CAST(SYSUTCDATETIME() AS DATE),
  created_at      DATETIME2 NOT NULL CONSTRAINT df_rr_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT uq_rr_key UNIQUE (key_name)
);

-- Seed default rates
INSERT INTO fc_runner_rates (key_name, label, amount_sgd) VALUES
  ('per_detail',    N'Per Detail Rate',      2.00),
  ('major_tier_1',  N'Major Job Tier 1',    12.00),
  ('major_tier_2',  N'Major Job Tier 2',    25.00),
  ('major_tier_3',  N'Major Job Tier 3',    40.00);

-- Optional runner_email on tokens (for legacy/non-FleetOps senders)
IF COL_LENGTH('fc_runner_tokens', 'runner_email') IS NULL
  ALTER TABLE fc_runner_tokens ADD runner_email VARCHAR(255);
