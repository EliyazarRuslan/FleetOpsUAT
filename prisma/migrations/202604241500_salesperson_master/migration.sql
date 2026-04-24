-- Salesperson master — canonical, unique list of salesperson names used across
-- operational tables (fc_fleet_listing.salesman, fc_agreements.salesman,
-- fc_customers.salesman, fc_cce_assignments.sales). Enables admin management
-- (rename, deactivate, onboard) decoupled from per-record free-text entries.
--
-- Idempotent: guarded with IF OBJECT_ID so re-applying is a no-op.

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
