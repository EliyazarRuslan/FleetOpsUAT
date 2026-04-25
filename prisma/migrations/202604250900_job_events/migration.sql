-- ─────────────────────────────────────────────────────────────────────────
-- fc_job_events — append-only event log for every job state change.
--
-- Design:
--   * One row per state transition. Never updated. Never deleted.
--   * Replaces ad-hoc WhatsApp updates as the system-of-record for
--     "who has the vehicle now / when did X happen".
--   * Foundation under Phases 2 (Smart Dispatch), 3 (Mobile App),
--     5 (Auto Closure), 6 (Live Dashboard + SLA Alerts).
--   * Existing tables (fc_detailing_jobs, breakdown_cases,
--     fc_replacement_pool, vehicle_events) keep their own state for
--     backward compatibility. Producers can dual-write during migration.
--
-- Idempotent: guarded with IF OBJECT_ID so re-applying is a no-op.
-- ─────────────────────────────────────────────────────────────────────────

IF OBJECT_ID('fc_job_events', 'U') IS NULL
BEGIN
  CREATE TABLE fc_job_events (
    id              VARCHAR(100)  NOT NULL CONSTRAINT pk_fc_job_events PRIMARY KEY,

    -- Subject: which vehicle does this event affect?
    vehicle_id      VARCHAR(100)  NULL,
    vehicle_no      NVARCHAR(50)  NULL,            -- denormalized; LIKE / dashboard joins

    -- Owner: which job/case ties these events together?
    job_type        NVARCHAR(32)  NOT NULL,         -- DETAILING | BREAKDOWN | RECOVERY | WORKSHOP | REPLACEMENT | OTHER
    job_ref_table   NVARCHAR(64)  NULL,             -- e.g. 'fc_detailing_jobs', 'breakdown_cases'
    job_ref_id      NVARCHAR(100) NULL,             -- FK soft-link to that table's id

    -- Transition
    event_type      NVARCHAR(64)  NOT NULL,         -- CREATED | ROUTED | PICKED_UP | ARRIVED_WORKSHOP | READY | RETURNED | COMPLETED | VOUCHER_SENT | INVOICE_DRAFTED | SLA_BREACH | …
    event_summary   NVARCHAR(500) NULL,             -- short human-readable line for timelines
    payload         NVARCHAR(MAX) NULL,             -- JSON — event-specific data (mileage, amount, photo refs, route…)

    -- Provenance
    actor_user_id    INT           NULL,            -- nullable — SYSTEM events
    actor_user_email NVARCHAR(200) NULL,
    actor_role       NVARCHAR(50)  NULL,            -- DRIVER | RECOVERY | WORKSHOP | CCE | SYSTEM | …

    -- Evidence (mobile app)
    geo_lat          DECIMAL(9, 6) NULL,
    geo_lng          DECIMAL(9, 6) NULL,
    photo_ids        NVARCHAR(2000) NULL,           -- JSON array of fc_photos.id

    occurred_at     DATETIME2     NOT NULL CONSTRAINT df_fc_job_events_occurred DEFAULT SYSUTCDATETIME(),
    created_at      DATETIME2     NOT NULL CONSTRAINT df_fc_job_events_created  DEFAULT SYSUTCDATETIME()
  );

  -- Hot paths:
  --   "what's happening with this vehicle?"
  CREATE INDEX idx_fc_job_events_vehicle_time
    ON fc_job_events(vehicle_id, occurred_at DESC);

  --   "history of this job"
  CREATE INDEX idx_fc_job_events_jobref_time
    ON fc_job_events(job_ref_id, occurred_at DESC);

  --   "all events of type X in window" (analytics + SLA)
  CREATE INDEX idx_fc_job_events_type_time
    ON fc_job_events(event_type, occurred_at);

  --   pure time-window scans for dashboards
  CREATE INDEX idx_fc_job_events_time
    ON fc_job_events(occurred_at);
END;
GO
