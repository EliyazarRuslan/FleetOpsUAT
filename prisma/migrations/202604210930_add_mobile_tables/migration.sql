-- Mobile App Backend: user accounts, devices (FCM), breakdown reports submitted
-- from the field, and report photos. All tables are new and idempotent guards
-- are used so this migration can be safely re-run.

-- ── mobile_users ────────────────────────────────────────────
IF OBJECT_ID('dbo.mobile_users', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.mobile_users (
    id              NVARCHAR(100) NOT NULL CONSTRAINT pk_mobile_users PRIMARY KEY,
    email           NVARCHAR(255) NOT NULL,
    password_hash   NVARCHAR(255) NOT NULL,
    full_name       NVARCHAR(255) NOT NULL,
    phone           NVARCHAR(50)  NULL,
    role            NVARCHAR(50)  NOT NULL CONSTRAINT df_mobile_users_role DEFAULT ('FIELD_OFFICER'),
    active          BIT           NOT NULL CONSTRAINT df_mobile_users_active DEFAULT (1),
    last_login_at   DATETIME2     NULL,
    created_at      DATETIME2     NOT NULL CONSTRAINT df_mobile_users_created_at DEFAULT (GETDATE()),
    updated_at      DATETIME2     NOT NULL CONSTRAINT df_mobile_users_updated_at DEFAULT (GETDATE()),
    CONSTRAINT uq_mobile_users_email UNIQUE (email)
  );
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'idx_mobile_users_email' AND object_id = OBJECT_ID('dbo.mobile_users')
)
  CREATE INDEX idx_mobile_users_email ON dbo.mobile_users (email);

-- ── mobile_devices ──────────────────────────────────────────
IF OBJECT_ID('dbo.mobile_devices', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.mobile_devices (
    id               NVARCHAR(100) NOT NULL CONSTRAINT pk_mobile_devices PRIMARY KEY,
    mobile_user_id   NVARCHAR(100) NOT NULL,
    device_id        NVARCHAR(200) NOT NULL,
    fcm_token        NVARCHAR(500) NOT NULL,
    platform         NVARCHAR(20)  NOT NULL CONSTRAINT df_mobile_devices_platform DEFAULT ('ANDROID'),
    app_version      NVARCHAR(50)  NULL,
    last_seen_at     DATETIME2     NOT NULL CONSTRAINT df_mobile_devices_last_seen_at DEFAULT (GETDATE()),
    created_at       DATETIME2     NOT NULL CONSTRAINT df_mobile_devices_created_at DEFAULT (GETDATE()),
    CONSTRAINT fk_mobile_devices_user
      FOREIGN KEY (mobile_user_id) REFERENCES dbo.mobile_users (id)
      ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT uq_mobile_devices_user_device UNIQUE (mobile_user_id, device_id)
  );
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'idx_mobile_devices_token' AND object_id = OBJECT_ID('dbo.mobile_devices')
)
  CREATE INDEX idx_mobile_devices_token ON dbo.mobile_devices (fcm_token);

-- ── breakdown_reports ───────────────────────────────────────
IF OBJECT_ID('dbo.breakdown_reports', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.breakdown_reports (
    id                       NVARCHAR(100)  NOT NULL CONSTRAINT pk_breakdown_reports PRIMARY KEY,
    breakdown_case_id        NVARCHAR(100)  NULL,
    mobile_user_id           NVARCHAR(100)  NOT NULL,

    -- Activation
    activation_date          DATE           NULL,
    activation_time          NVARCHAR(10)   NULL,
    call_taken_by            NVARCHAR(255)  NOT NULL,
    job_type                 NVARCHAR(50)   NOT NULL,

    -- Vehicle
    vehicle_number           NVARCHAR(50)   NULL,
    model                    NVARCHAR(255)  NOT NULL,
    company                  NVARCHAR(255)  NOT NULL,

    -- Caller
    caller_name              NVARCHAR(255)  NOT NULL,
    caller_phone             NVARCHAR(50)   NOT NULL,

    -- Incident
    location                 NVARCHAR(500)  NOT NULL,
    breakdown_details        NVARCHAR(2000) NOT NULL,
    remarks                  NVARCHAR(2000) NOT NULL,
    replacement_needed       BIT            NOT NULL,

    -- Workshop Info
    workshop                 NVARCHAR(255)  NULL,
    accident_to              NVARCHAR(255)  NULL,
    towing_vendor            NVARCHAR(255)  NULL,
    tow_phone                NVARCHAR(50)   NULL,
    reg_date                 DATE           NULL,

    -- Key handling
    key_press_remote_only    BIT            NOT NULL CONSTRAINT df_breakdown_reports_key_remote DEFAULT (0),
    key_press_manual_only    BIT            NOT NULL CONSTRAINT df_breakdown_reports_key_manual DEFAULT (0),

    -- Customer status flags
    cce_customer             BIT            NOT NULL CONSTRAINT df_breakdown_reports_cce DEFAULT (0),
    dfs_fmp                  BIT            NOT NULL CONSTRAINT df_breakdown_reports_dfs_fmp DEFAULT (0),
    vep                      BIT            NOT NULL CONSTRAINT df_breakdown_reports_vep DEFAULT (0),
    no_repl_clause           BIT            NOT NULL CONSTRAINT df_breakdown_reports_no_repl DEFAULT (0),

    -- Servicing
    next_servicing_mileage   INT            NULL,
    obu_install_by           NVARCHAR(255)  NULL,
    obu_number               NVARCHAR(100)  NULL,

    -- Sync metadata
    submitted_at             DATETIME2      NOT NULL CONSTRAINT df_breakdown_reports_submitted_at DEFAULT (GETDATE()),
    client_report_id         NVARCHAR(100)  NULL,
    created_at               DATETIME2      NOT NULL CONSTRAINT df_breakdown_reports_created_at DEFAULT (GETDATE()),
    updated_at               DATETIME2      NOT NULL CONSTRAINT df_breakdown_reports_updated_at DEFAULT (GETDATE()),

    CONSTRAINT fk_breakdown_reports_user
      FOREIGN KEY (mobile_user_id) REFERENCES dbo.mobile_users (id)
      ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT fk_breakdown_reports_case
      FOREIGN KEY (breakdown_case_id) REFERENCES dbo.breakdown_cases (id)
      ON DELETE NO ACTION ON UPDATE NO ACTION
  );
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'idx_breakdown_reports_case' AND object_id = OBJECT_ID('dbo.breakdown_reports')
)
  CREATE INDEX idx_breakdown_reports_case ON dbo.breakdown_reports (breakdown_case_id);

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'idx_breakdown_reports_user' AND object_id = OBJECT_ID('dbo.breakdown_reports')
)
  CREATE INDEX idx_breakdown_reports_user ON dbo.breakdown_reports (mobile_user_id);

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'idx_breakdown_reports_submitted' AND object_id = OBJECT_ID('dbo.breakdown_reports')
)
  CREATE INDEX idx_breakdown_reports_submitted ON dbo.breakdown_reports (submitted_at);

-- ── breakdown_report_photos ─────────────────────────────────
IF OBJECT_ID('dbo.breakdown_report_photos', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.breakdown_report_photos (
    id                   NVARCHAR(100) NOT NULL CONSTRAINT pk_breakdown_report_photos PRIMARY KEY,
    breakdown_report_id  NVARCHAR(100) NOT NULL,
    url                  NVARCHAR(500) NOT NULL,
    mime_type            NVARCHAR(100) NULL,
    size_bytes           INT           NULL,
    created_at           DATETIME2     NOT NULL CONSTRAINT df_breakdown_report_photos_created_at DEFAULT (GETDATE()),
    CONSTRAINT fk_breakdown_report_photos_report
      FOREIGN KEY (breakdown_report_id) REFERENCES dbo.breakdown_reports (id)
      ON DELETE CASCADE ON UPDATE NO ACTION
  );
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'idx_breakdown_report_photos_report' AND object_id = OBJECT_ID('dbo.breakdown_report_photos')
)
  CREATE INDEX idx_breakdown_report_photos_report ON dbo.breakdown_report_photos (breakdown_report_id);
