-- fc_runner_tokens: short-lived, PIN-gated links sent to pickup runners.
CREATE TABLE fc_runner_tokens (
  token         VARCHAR(64) NOT NULL PRIMARY KEY,
  job_id        NVARCHAR(100) NOT NULL,
  runner_name   NVARCHAR(255),
  runner_phone  VARCHAR(32),
  pin_hash      VARCHAR(200) NOT NULL,        -- bcrypt hash of 4-digit PIN
  created_by    INT,                          -- users.id
  created_at    DATETIME2 NOT NULL CONSTRAINT df_runner_tokens_created_at DEFAULT SYSUTCDATETIME(),
  expires_at    DATETIME2 NOT NULL,           -- created_at + 48h
  revoked_at    DATETIME2,
  submissions   INT NOT NULL CONSTRAINT df_runner_tokens_submissions DEFAULT 0,
  CONSTRAINT fk_runner_tokens_job FOREIGN KEY (job_id) REFERENCES fc_detailing_jobs(id) ON DELETE CASCADE
);
CREATE INDEX ix_runner_tokens_job ON fc_runner_tokens(job_id);
CREATE INDEX ix_runner_tokens_expires ON fc_runner_tokens(expires_at);

-- fc_runner_token_events: audit log + manager timeline source
CREATE TABLE fc_runner_token_events (
  id          INT IDENTITY(1,1) PRIMARY KEY,
  token       VARCHAR(64) NOT NULL,
  event_type  VARCHAR(30) NOT NULL,  -- VIEWED | VERIFIED | STATUS_CHANGE | PHOTO | SUBMITTED
  status      VARCHAR(30),           -- TO_START | EN_ROUTE | PICKED_UP | DELIVERED | ISSUE
  remarks     NVARCHAR(500),
  photo_url   NVARCHAR(MAX),
  ip          VARCHAR(64),
  user_agent  NVARCHAR(255),
  created_at  DATETIME2 NOT NULL CONSTRAINT df_runner_token_events_created_at DEFAULT SYSUTCDATETIME(),
  CONSTRAINT fk_runner_events_token FOREIGN KEY (token) REFERENCES fc_runner_tokens(token) ON DELETE CASCADE
);
CREATE INDEX ix_runner_events_token ON fc_runner_token_events(token);
CREATE INDEX ix_runner_events_created ON fc_runner_token_events(created_at);

-- Extend detailing jobs with runner-status snapshot.
ALTER TABLE fc_detailing_jobs ADD
  runner_status        VARCHAR(30),        -- cached current status for UI
  runner_arrival_at    DATETIME2,
  runner_remarks       NVARCHAR(500);
