BEGIN TRY

BEGIN TRAN;

-- CreateSchema
IF NOT EXISTS (SELECT * FROM sys.schemas WHERE name = N'dbo') EXEC sp_executesql N'CREATE SCHEMA [dbo];';

-- NOTE: dbo.users already exists (shared with GBCR Platform). Do NOT recreate.

-- CreateTable
CREATE TABLE [dbo].[vehicles] (
    [id] NVARCHAR(100) NOT NULL,
    [external_id] NVARCHAR(100),
    [vehicle_number] NVARCHAR(50) NOT NULL,
    [model] NVARCHAR(255) NOT NULL,
    [vehicle_type] NVARCHAR(50),
    [vehicle_class] NVARCHAR(50),
    [location] NVARCHAR(255),
    [workshop_preference] NVARCHAR(255),
    [cce_owner] NVARCHAR(255),
    [backup_owner] NVARCHAR(255),
    [fleet_source] NVARCHAR(32) NOT NULL CONSTRAINT [vehicles_fleet_source_df] DEFAULT 'FABRIC',
    [master_synced_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [vehicles_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [vehicles_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [vehicles_vehicle_number_key] UNIQUE NONCLUSTERED ([vehicle_number])
);

-- CreateTable (renamed from vehicle_overrides to avoid conflict with existing GBCR table)
CREATE TABLE [dbo].[fc_vehicle_overrides] (
    [id] NVARCHAR(100) NOT NULL,
    [vehicle_id] NVARCHAR(100) NOT NULL,
    [location] NVARCHAR(255),
    [model] NVARCHAR(255),
    [vehicle_type] NVARCHAR(50),
    [vehicle_class] NVARCHAR(50),
    [workshop_preference] NVARCHAR(255),
    [cce_owner] NVARCHAR(255),
    [backup_owner] NVARCHAR(255),
    [notes] NVARCHAR(1000),
    [updated_by_user_id] INT,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [fc_vehicle_overrides_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [fc_vehicle_overrides_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [fc_vehicle_overrides_vehicle_id_key] UNIQUE NONCLUSTERED ([vehicle_id])
);

-- CreateTable
CREATE TABLE [dbo].[vehicle_statuses] (
    [id] NVARCHAR(100) NOT NULL,
    [vehicle_id] NVARCHAR(100) NOT NULL,
    [code] NVARCHAR(50) NOT NULL,
    [label] NVARCHAR(255),
    [source] NVARCHAR(50) NOT NULL CONSTRAINT [vehicle_statuses_source_df] DEFAULT 'SYSTEM',
    [is_current] BIT NOT NULL CONSTRAINT [vehicle_statuses_is_current_df] DEFAULT 1,
    [effective_at] DATETIME2 NOT NULL CONSTRAINT [vehicle_statuses_effective_at_df] DEFAULT CURRENT_TIMESTAMP,
    [expires_at] DATETIME2,
    [job_id] NVARCHAR(100),
    [breakdown_case_id] NVARCHAR(100),
    [assignment_id] NVARCHAR(100),
    [refreshed_at] DATETIME2 NOT NULL CONSTRAINT [vehicle_statuses_refreshed_at_df] DEFAULT CURRENT_TIMESTAMP,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [vehicle_statuses_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [vehicle_statuses_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[jobs] (
    [id] NVARCHAR(100) NOT NULL,
    [external_reference] NVARCHAR(100),
    [job_type] NVARCHAR(50) NOT NULL,
    [status] NVARCHAR(32) NOT NULL CONSTRAINT [jobs_status_df] DEFAULT 'PENDING',
    [priority] NVARCHAR(32) NOT NULL CONSTRAINT [jobs_priority_df] DEFAULT 'NORMAL',
    [title] NVARCHAR(255) NOT NULL,
    [scheduled_start_at] DATETIME2,
    [scheduled_end_at] DATETIME2,
    [branch_code] NVARCHAR(50),
    [coordinator_name] NVARCHAR(255),
    [source_vehicle_id] NVARCHAR(100),
    [replacement_vehicle_id] NVARCHAR(100),
    [created_by_user_id] INT,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [jobs_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [jobs_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable (renamed from replacement_assignments to avoid conflict with existing GBCR table)
CREATE TABLE [dbo].[fc_replacement_assignments] (
    [id] NVARCHAR(100) NOT NULL,
    [job_id] NVARCHAR(100),
    [source_vehicle_id] NVARCHAR(100) NOT NULL,
    [replacement_vehicle_id] NVARCHAR(100) NOT NULL,
    [status] NVARCHAR(32) NOT NULL CONSTRAINT [fc_replacement_assignments_status_df] DEFAULT 'PLANNED',
    [assigned_at] DATETIME2 NOT NULL CONSTRAINT [fc_replacement_assignments_assigned_at_df] DEFAULT CURRENT_TIMESTAMP,
    [starts_at] DATETIME2,
    [ends_at] DATETIME2,
    [notes] NVARCHAR(1000),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [fc_replacement_assignments_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [fc_replacement_assignments_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[breakdown_cases] (
    [id] NVARCHAR(100) NOT NULL,
    [vehicle_id] NVARCHAR(100) NOT NULL,
    [job_id] NVARCHAR(100),
    [reported_by_user_id] INT,
    [status] NVARCHAR(32) NOT NULL CONSTRAINT [breakdown_cases_status_df] DEFAULT 'OPEN',
    [severity] NVARCHAR(32) NOT NULL CONSTRAINT [breakdown_cases_severity_df] DEFAULT 'NORMAL',
    [summary] NVARCHAR(500) NOT NULL,
    [location] NVARCHAR(255),
    [tow_required] BIT NOT NULL CONSTRAINT [breakdown_cases_tow_required_df] DEFAULT 0,
    [workshop_name] NVARCHAR(255),
    [reported_at] DATETIME2 NOT NULL CONSTRAINT [breakdown_cases_reported_at_df] DEFAULT CURRENT_TIMESTAMP,
    [resolved_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [breakdown_cases_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [breakdown_cases_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[vehicle_events] (
    [id] NVARCHAR(100) NOT NULL,
    [vehicle_id] NVARCHAR(100) NOT NULL,
    [job_id] NVARCHAR(100),
    [actor_user_id] INT,
    [event_type] NVARCHAR(50) NOT NULL,
    [event_summary] NVARCHAR(500) NOT NULL,
    [event_payload] NVARCHAR(2000),
    [occurred_at] DATETIME2 NOT NULL CONSTRAINT [vehicle_events_occurred_at_df] DEFAULT CURRENT_TIMESTAMP,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [vehicle_events_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [vehicle_events_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[import_batches] (
    [id] NVARCHAR(100) NOT NULL,
    [source] NVARCHAR(50) NOT NULL,
    [status] NVARCHAR(32) NOT NULL CONSTRAINT [import_batches_status_df] DEFAULT 'RUNNING',
    [started_by_user_id] INT,
    [started_at] DATETIME2 NOT NULL CONSTRAINT [import_batches_started_at_df] DEFAULT CURRENT_TIMESTAMP,
    [completed_at] DATETIME2,
    [total_rows] INT NOT NULL CONSTRAINT [import_batches_total_rows_df] DEFAULT 0,
    [success_rows] INT NOT NULL CONSTRAINT [import_batches_success_rows_df] DEFAULT 0,
    [failed_rows] INT NOT NULL CONSTRAINT [import_batches_failed_rows_df] DEFAULT 0,
    [summary] NVARCHAR(1000),
    CONSTRAINT [import_batches_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[import_rows] (
    [id] NVARCHAR(100) NOT NULL,
    [batch_id] NVARCHAR(100) NOT NULL,
    [vehicle_id] NVARCHAR(100),
    [source_sheet] NVARCHAR(100) NOT NULL,
    [source_row_number] INT NOT NULL,
    [external_vehicle_ref] NVARCHAR(100),
    [mapping_status] NVARCHAR(32) NOT NULL CONSTRAINT [import_rows_mapping_status_df] DEFAULT 'PENDING',
    [raw_payload] NVARCHAR(4000),
    [error_message] NVARCHAR(1000),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [import_rows_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [import_rows_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[exception_items] (
    [id] NVARCHAR(100) NOT NULL,
    [exception_type] NVARCHAR(50) NOT NULL,
    [status] NVARCHAR(32) NOT NULL CONSTRAINT [exception_items_status_df] DEFAULT 'OPEN',
    [priority] NVARCHAR(32) NOT NULL CONSTRAINT [exception_items_priority_df] DEFAULT 'NORMAL',
    [title] NVARCHAR(255) NOT NULL,
    [description] NVARCHAR(1000),
    [vehicle_id] NVARCHAR(100),
    [job_id] NVARCHAR(100),
    [breakdown_case_id] NVARCHAR(100),
    [detected_at] DATETIME2 NOT NULL CONSTRAINT [exception_items_detected_at_df] DEFAULT CURRENT_TIMESTAMP,
    [resolved_at] DATETIME2,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [exception_items_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [exception_items_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- Indexes: vehicles
CREATE NONCLUSTERED INDEX [idx_vehicles_external_id] ON [dbo].[vehicles]([external_id]);
CREATE NONCLUSTERED INDEX [idx_vehicles_number] ON [dbo].[vehicles]([vehicle_number]);
CREATE NONCLUSTERED INDEX [idx_vehicles_synced_at] ON [dbo].[vehicles]([master_synced_at]);

-- Indexes: fc_vehicle_overrides
CREATE NONCLUSTERED INDEX [idx_fc_vehicle_overrides_updated_at] ON [dbo].[fc_vehicle_overrides]([updated_at]);

-- Indexes: vehicle_statuses
CREATE NONCLUSTERED INDEX [idx_vehicle_statuses_current] ON [dbo].[vehicle_statuses]([vehicle_id], [is_current]);
CREATE NONCLUSTERED INDEX [idx_vehicle_statuses_code_refresh] ON [dbo].[vehicle_statuses]([code], [refreshed_at]);
CREATE NONCLUSTERED INDEX [idx_vehicle_statuses_breakdown_case] ON [dbo].[vehicle_statuses]([breakdown_case_id]);
CREATE NONCLUSTERED INDEX [idx_vehicle_statuses_assignment] ON [dbo].[vehicle_statuses]([assignment_id]);

-- Indexes: jobs
CREATE NONCLUSTERED INDEX [idx_jobs_external_reference] ON [dbo].[jobs]([external_reference]);
CREATE NONCLUSTERED INDEX [idx_jobs_status_start] ON [dbo].[jobs]([status], [scheduled_start_at]);
CREATE NONCLUSTERED INDEX [idx_jobs_type_start] ON [dbo].[jobs]([job_type], [scheduled_start_at]);

-- Indexes: fc_replacement_assignments
CREATE NONCLUSTERED INDEX [idx_fc_replacement_assignments_status] ON [dbo].[fc_replacement_assignments]([status], [assigned_at]);
CREATE NONCLUSTERED INDEX [idx_fc_replacement_assignments_vehicle_status] ON [dbo].[fc_replacement_assignments]([replacement_vehicle_id], [status]);

-- Indexes: breakdown_cases
CREATE NONCLUSTERED INDEX [idx_breakdown_cases_status] ON [dbo].[breakdown_cases]([status], [reported_at]);
CREATE NONCLUSTERED INDEX [idx_breakdown_cases_vehicle_status] ON [dbo].[breakdown_cases]([vehicle_id], [status]);

-- Indexes: vehicle_events
CREATE NONCLUSTERED INDEX [idx_vehicle_events_vehicle_time] ON [dbo].[vehicle_events]([vehicle_id], [occurred_at]);
CREATE NONCLUSTERED INDEX [idx_vehicle_events_type_time] ON [dbo].[vehicle_events]([event_type], [occurred_at]);

-- Indexes: import_batches
CREATE NONCLUSTERED INDEX [idx_import_batches_source_started] ON [dbo].[import_batches]([source], [started_at]);
CREATE NONCLUSTERED INDEX [idx_import_batches_status_started] ON [dbo].[import_batches]([status], [started_at]);

-- Indexes: import_rows
CREATE NONCLUSTERED INDEX [idx_import_rows_batch_status] ON [dbo].[import_rows]([batch_id], [mapping_status]);
CREATE NONCLUSTERED INDEX [idx_import_rows_vehicle_ref] ON [dbo].[import_rows]([external_vehicle_ref]);

-- Indexes: exception_items
CREATE NONCLUSTERED INDEX [idx_exception_items_status_priority] ON [dbo].[exception_items]([status], [priority]);
CREATE NONCLUSTERED INDEX [idx_exception_items_vehicle] ON [dbo].[exception_items]([vehicle_id]);
CREATE NONCLUSTERED INDEX [idx_exception_items_detected_at] ON [dbo].[exception_items]([detected_at]);

-- Foreign keys: fc_vehicle_overrides
ALTER TABLE [dbo].[fc_vehicle_overrides] ADD CONSTRAINT [fc_vehicle_overrides_vehicle_id_fkey] FOREIGN KEY ([vehicle_id]) REFERENCES [dbo].[vehicles]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE [dbo].[fc_vehicle_overrides] ADD CONSTRAINT [fc_vehicle_overrides_updated_by_user_id_fkey] FOREIGN KEY ([updated_by_user_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Foreign keys: vehicle_statuses
ALTER TABLE [dbo].[vehicle_statuses] ADD CONSTRAINT [vehicle_statuses_vehicle_id_fkey] FOREIGN KEY ([vehicle_id]) REFERENCES [dbo].[vehicles]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE [dbo].[vehicle_statuses] ADD CONSTRAINT [vehicle_statuses_job_id_fkey] FOREIGN KEY ([job_id]) REFERENCES [dbo].[jobs]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Foreign keys: jobs
ALTER TABLE [dbo].[jobs] ADD CONSTRAINT [jobs_source_vehicle_id_fkey] FOREIGN KEY ([source_vehicle_id]) REFERENCES [dbo].[vehicles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[jobs] ADD CONSTRAINT [jobs_replacement_vehicle_id_fkey] FOREIGN KEY ([replacement_vehicle_id]) REFERENCES [dbo].[vehicles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[jobs] ADD CONSTRAINT [jobs_created_by_user_id_fkey] FOREIGN KEY ([created_by_user_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Foreign keys: fc_replacement_assignments
ALTER TABLE [dbo].[fc_replacement_assignments] ADD CONSTRAINT [fc_replacement_assignments_job_id_fkey] FOREIGN KEY ([job_id]) REFERENCES [dbo].[jobs]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[fc_replacement_assignments] ADD CONSTRAINT [fc_replacement_assignments_source_vehicle_id_fkey] FOREIGN KEY ([source_vehicle_id]) REFERENCES [dbo].[vehicles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[fc_replacement_assignments] ADD CONSTRAINT [fc_replacement_assignments_replacement_vehicle_id_fkey] FOREIGN KEY ([replacement_vehicle_id]) REFERENCES [dbo].[vehicles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Foreign keys: breakdown_cases
ALTER TABLE [dbo].[breakdown_cases] ADD CONSTRAINT [breakdown_cases_vehicle_id_fkey] FOREIGN KEY ([vehicle_id]) REFERENCES [dbo].[vehicles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[breakdown_cases] ADD CONSTRAINT [breakdown_cases_job_id_fkey] FOREIGN KEY ([job_id]) REFERENCES [dbo].[jobs]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[breakdown_cases] ADD CONSTRAINT [breakdown_cases_reported_by_user_id_fkey] FOREIGN KEY ([reported_by_user_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Foreign keys: vehicle_events
ALTER TABLE [dbo].[vehicle_events] ADD CONSTRAINT [vehicle_events_vehicle_id_fkey] FOREIGN KEY ([vehicle_id]) REFERENCES [dbo].[vehicles]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE [dbo].[vehicle_events] ADD CONSTRAINT [vehicle_events_job_id_fkey] FOREIGN KEY ([job_id]) REFERENCES [dbo].[jobs]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[vehicle_events] ADD CONSTRAINT [vehicle_events_actor_user_id_fkey] FOREIGN KEY ([actor_user_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Foreign keys: import_batches
ALTER TABLE [dbo].[import_batches] ADD CONSTRAINT [import_batches_started_by_user_id_fkey] FOREIGN KEY ([started_by_user_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Foreign keys: import_rows
ALTER TABLE [dbo].[import_rows] ADD CONSTRAINT [import_rows_batch_id_fkey] FOREIGN KEY ([batch_id]) REFERENCES [dbo].[import_batches]([id]) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE [dbo].[import_rows] ADD CONSTRAINT [import_rows_vehicle_id_fkey] FOREIGN KEY ([vehicle_id]) REFERENCES [dbo].[vehicles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Foreign keys: exception_items
ALTER TABLE [dbo].[exception_items] ADD CONSTRAINT [exception_items_vehicle_id_fkey] FOREIGN KEY ([vehicle_id]) REFERENCES [dbo].[vehicles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[exception_items] ADD CONSTRAINT [exception_items_job_id_fkey] FOREIGN KEY ([job_id]) REFERENCES [dbo].[jobs]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[exception_items] ADD CONSTRAINT [exception_items_breakdown_case_id_fkey] FOREIGN KEY ([breakdown_case_id]) REFERENCES [dbo].[breakdown_cases]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
