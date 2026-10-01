-- PROD schema drift check — generated 2026-10-02 from every migration under scripts/.
-- READ-ONLY. Run in SSMS against CRMDB01V / GBCR_Platform. Lists what the app
-- code expects but the database lacks. Empty result sets = nothing missing.
-- Fix each missing item by running the matching scripts/add-*.ts (idempotent)
-- on the PROD app server, e.g.  npx tsx scripts/add-detailing-veh-repl-remarks.ts

DECLARE @cols TABLE (tbl SYSNAME, col SYSNAME);
INSERT INTO @cols (tbl, col) VALUES
  ('breakdown_cases', 'hold_reason'),
  ('breakdown_cases', 'hold_status'),
  ('breakdown_cases', 'source_detailing_job_id'),
  ('breakdown_report_photos', 'client_report_id'),
  ('breakdown_reports', 'client_report_id'),
  ('detailing_reports', 'failed_at'),
  ('detailing_reports', 'failed_by'),
  ('detailing_reports', 'failure_reason'),
  ('detailing_reports', 'failure_reviewed_at'),
  ('detailing_reports', 'failure_reviewed_by'),
  ('detailing_reports', 'replacement_fuel_type'),
  ('detailing_reports', 'replacement_vep_number'),
  ('detailing_reports', 'vep_number'),
  ('fc_accident_cases', 'billed_at'),
  ('fc_accident_cases', 'mx_closed_at'),
  ('fc_accident_cases', 'repair_done_at'),
  ('fc_call_intakes', 'channel'),
  ('fc_customer_charges', 'claim_id'),
  ('fc_detailing_jobs', 'checklist_photos'),
  ('fc_detailing_jobs', 'completed_by'),
  ('fc_detailing_jobs', 'current_mileage'),
  ('fc_detailing_jobs', 'current_mileage_at'),
  ('fc_detailing_jobs', 'current_mileage_by'),
  ('fc_detailing_jobs', 'mobile_draft'),
  ('fc_detailing_jobs', 'photo_urls'),
  ('fc_detailing_jobs', 'ready_return_at'),
  ('fc_detailing_jobs', 'reopen_requested_at'),
  ('fc_detailing_jobs', 'reopen_requested_by'),
  ('fc_detailing_jobs', 'reopen_status'),
  ('fc_detailing_jobs', 'replacement_decision'),
  ('fc_detailing_jobs', 'veh_repl_remarks'),
  ('fc_detailing_jobs', 'workshop_scopes'),
  ('fc_employee_profiles', 'sat_group'),
  ('fc_fleet_listing', 'date_of_recall'),
  ('fc_fleet_listing', 'fuel_type'),
  ('fc_fleet_listing', 'obu_number'),
  ('fc_fleet_listing', 'recall_campaign'),
  ('fc_incentives', 'approved_at'),
  ('fc_incentives', 'approved_by_user_id'),
  ('fc_incentives', 'period_month'),
  ('fc_incentives', 'role'),
  ('fc_incentives', 'source_ref'),
  ('fc_incentives', 'user_id'),
  ('fc_pool_categories', 'scope'),
  ('fc_replacement_pool', 'category'),
  ('fc_standby_vehicles', 'category'),
  ('fc_timesheet_adjustments', 'deduction_remarks'),
  ('fc_timesheet_adjustments', 'incentive_deduction'),
  ('fc_vehicle_availability', 'parking'),
  ('quotations', 'assigned_approver'),
  ('quotations', 'pdf_url'),
  ('quotations', 'source'),
  ('users', 'failed_login_count'),
  ('users', 'first_name'),
  ('users', 'last_activity_at'),
  ('users', 'last_name'),
  ('users', 'locked_until'),
  ('users', 'pin_hash'),
  ('users', 'roles');

DECLARE @tbls TABLE (tbl SYSNAME);
INSERT INTO @tbls (tbl) VALUES
  ('fc_breakdown_prefills'),
  ('fc_breakdown_roster_adjustments'),
  ('fc_breakdown_roster_days'),
  ('fc_breakdown_roster_rates'),
  ('fc_cron_settings'),
  ('fc_customer_bill_lines'),
  ('fc_customer_bills'),
  ('fc_customer_claim_photos'),
  ('fc_customer_claims'),
  ('fc_detailing_job_moves'),
  ('fc_employee_profiles'),
  ('fc_field_permissions'),
  ('fc_incentive_rules'),
  ('fc_integration_messages'),
  ('fc_location_pings'),
  ('fc_login_events'),
  ('fc_lta_inspection_documents'),
  ('fc_maintenance_history'),
  ('fc_maintenance_plans'),
  ('fc_maintenance_readings'),
  ('fc_maintenance_requests'),
  ('fc_migration_markers'),
  ('fc_pool_categories'),
  ('fc_public_holidays'),
  ('fc_quotation_approvers'),
  ('fc_replacement_events'),
  ('fc_sharepoint_files'),
  ('fc_slot_capacity'),
  ('fc_srt_week_leads'),
  ('fc_standby_vehicles'),
  ('fc_timesheet_adjustments'),
  ('fc_timesheet_deductions'),
  ('fc_timesheet_incentive_rows'),
  ('fc_timesheet_incentive_types'),
  ('fc_user_preferences'),
  ('fc_utilization_snapshots'),
  ('fc_vehicle_availability'),
  ('fc_vehicle_custody'),
  ('fc_vehicle_reading_photos'),
  ('fc_vehicle_readings'),
  ('fc_vehicle_voucher_forms'),
  ('fc_vendors'),
  ('fc_workflow_actions'),
  ('fc_workflow_delegates'),
  ('fc_workflow_group_members'),
  ('fc_workflow_groups'),
  ('fc_workflow_instances'),
  ('fc_workflow_processes'),
  ('fc_workflow_steps');

-- 1. Missing columns (table exists, column does not)
SELECT c.tbl AS [table], c.col AS [missing_column]
FROM @cols c
WHERE EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES t WHERE t.TABLE_NAME = c.tbl)
  AND NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS ic WHERE ic.TABLE_NAME = c.tbl AND ic.COLUMN_NAME = c.col)
ORDER BY 1, 2;

-- 2. Missing tables
SELECT t.tbl AS [missing_table]
FROM @tbls t
WHERE NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES it WHERE it.TABLE_NAME = t.tbl)
ORDER BY 1;
