-- ============================================================================
-- fleetops-command-center Migration Validation Queries
-- ----------------------------------------------------------------------------
-- Run after each import script completes.
-- Target:  MSSQL (SQL Server 2019+)
-- Schema:  fleetopscommandcenter DB on GBITR01V.goldbell.com.sg
-- Author:  Migration team
-- Version: 1.0
-- ----------------------------------------------------------------------------
-- Execution notes:
--   * Run section-by-section; do NOT wrap in a single batch unless you know
--     the script only queries (there are no DML statements here).
--   * All queries are read-only.
--   * Where a query is expected to return "0 rows", a non-zero result
--     indicates a migration defect that must be investigated before sign-off.
--   * Column names match the Prisma schema @@map() targets; if your DB uses
--     the legacy unprefixed names (e.g. `vehicles` instead of `fc_vehicles`),
--     search-and-replace before running.
-- ============================================================================

USE fleetopscommandcenter;
GO

SET NOCOUNT ON;
GO

PRINT '===== fleetops-command-center :: Post-Import Validation =====';
PRINT CONVERT(VARCHAR(30), SYSUTCDATETIME(), 126) + 'Z';
PRINT '';
GO


-- ============================================================================
-- 1. ROW COUNTS
-- ----------------------------------------------------------------------------
-- One query per imported table. Each has an expected range derived from the
-- Excel audit. Deviations beyond the noted tolerance indicate dropped rows,
-- header/skip-row misconfiguration, or duplicate filtering gone wrong.
-- ============================================================================

PRINT '----- 1. Row Counts -----';
GO

-- Should match "Fleet Listing" tab row count (~1580) +/-1% for skip rows.
-- Availability enrichment does not add rows; it updates existing fc_vehicles.
SELECT COUNT(*) AS vehicle_count FROM fc_vehicles;

-- VehicleStatus: one "current" status per active vehicle, plus history.
-- Expected ~1580 current rows + ~100-500 historical = ~1700-2100 total,
-- with fleet-bucket statuses seeded from the 8 Availability fleet-bucket tabs.
SELECT
    COUNT(*)                                               AS total_statuses,
    SUM(CASE WHEN is_current = 1 THEN 1 ELSE 0 END)        AS current_statuses,
    SUM(CASE WHEN is_current = 0 THEN 1 ELSE 0 END)        AS historical_statuses
FROM fc_vehicle_statuses;

-- ReplacementAssignment: one per active or completed replacement.
-- Expected ~80-150 based on Replacement Pool audit.
SELECT COUNT(*) AS replacement_assignment_count FROM fc_replacement_assignments;

-- Detailing Jobs: 31 days x ~3 time slots x ~8 jobs/slot = ~700-900 rows
-- for a full-month Detailing List import.
SELECT COUNT(*) AS detailing_job_count FROM fc_detailing_jobs;

-- Workshop Jobs: historical + in-progress. Expected ~400-700 for a full import.
SELECT COUNT(*) AS workshop_job_count FROM fc_workshop_jobs;

-- LtaInspection: one row per vehicle with LTA data (~1500-1800).
SELECT COUNT(*) AS lta_inspection_count FROM fc_lta_inspections;

-- AccidentCase: historical accidents (~200-400 rows).
SELECT COUNT(*) AS accident_case_count FROM fc_accident_cases;

-- VepRecord: Singapore VEP tracking (~1500-1800, one per vehicle).
SELECT COUNT(*) AS vep_record_count FROM fc_vep_records;

-- ObuRecord: OBU install log (~1500-1800).
SELECT COUNT(*) AS obu_record_count FROM fc_obu_records;

-- RecallCampaign: recall enrolments (~50-200).
SELECT COUNT(*) AS recall_campaign_count FROM fc_recall_campaigns;

-- CarTrackRecord: telematics contracts (~800-1500).
SELECT COUNT(*) AS car_track_count FROM fc_car_track_records;

-- AvpRecord: AVP tracking (~500-1200).
SELECT COUNT(*) AS avp_record_count FROM fc_avp_records;

-- VehicleKeyRecord: key inventory (~1500-1800).
SELECT COUNT(*) AS vehicle_key_count FROM fc_vehicle_keys;

-- CceAssignment: ~20-50 CCE-customer mappings.
SELECT COUNT(*) AS cce_assignment_count FROM fc_cce_assignments;

-- FmpRecord: FMP plans (~800-1500).
SELECT COUNT(*) AS fmp_record_count FROM fc_fmp_records;

-- VehicleServicing: one per vehicle-servicing-type combo (~2000-4000).
SELECT COUNT(*) AS vehicle_servicing_count FROM fc_vehicle_servicing;

-- AdBlueUsage: fill history (~500-2000).
SELECT COUNT(*) AS ad_blue_usage_count FROM ad_blue_usage;

-- SparePartHold: open + closed holds (~100-500).
SELECT COUNT(*) AS spare_part_hold_count FROM spare_part_hold;

-- ServicingCannotMissRule: ~1-3 rules per vehicle (~2000-5000).
SELECT COUNT(*) AS cannot_miss_rule_count FROM servicing_cannot_miss_rule;

-- VehicleCampaign: campaign enrolments (~100-800).
SELECT COUNT(*) AS vehicle_campaign_count FROM vehicle_campaign;

-- ManpowerPlan: 31 days x 4 categories x 2 types (projected/actual) = ~248 rows
-- for a full-month import. Small deviations expected for missing days.
SELECT COUNT(*) AS manpower_plan_count FROM manpower_plan;

-- ReplacementPool: orphan raw-SQL table (~80-150 pool vehicles).
SELECT COUNT(*) AS replacement_pool_count FROM fc_replacement_pool;

-- Bookings: orphan raw-SQL table (~200-2000 historical bookings).
SELECT COUNT(*) AS booking_count FROM bookings;

-- VehicleEvent: audit trail; grows over time, should be > 0 after first import.
SELECT COUNT(*) AS vehicle_event_count FROM fc_vehicle_events;

-- ----------------------------------------------------------------------------
-- Availability importer outputs (import-availability.ts)
-- ----------------------------------------------------------------------------

-- RentalAgreement: one row per agreement in the Availability workbook's
-- Agreement table (~800-1500 expected).
SELECT COUNT(*) AS total_agreements FROM fc_rental_agreements;

-- RentalAgreement duplicates: agreement_number must be unique.
SELECT COUNT(*) AS dup_agreements FROM (
    SELECT agreement_number, COUNT(*) AS c
    FROM fc_rental_agreements
    GROUP BY agreement_number
    HAVING COUNT(*) > 1
) t;

-- RentalAgreement FK integrity: vehicle_id, when present, must resolve.
SELECT COUNT(*) AS orphan_agreements
FROM fc_rental_agreements a
LEFT JOIN fc_vehicles v ON a.vehicle_id = v.id
WHERE a.vehicle_id IS NOT NULL AND v.id IS NULL;

-- Vehicle enrichment — chassisNo, engineNo, and COE expiry should be
-- populated after import-availability.ts runs in commit mode.
SELECT
    SUM(CASE WHEN chassis_no        IS NULL THEN 1 ELSE 0 END) AS null_chassis,
    SUM(CASE WHEN engine_no         IS NULL THEN 1 ELSE 0 END) AS null_engine,
    SUM(CASE WHEN coe_expiry_date   IS NULL THEN 1 ELSE 0 END) AS null_coe,
    COUNT(*)                                                   AS total
FROM fc_vehicles;

-- VehicleStatus fleet-bucket distribution — one status per fleet-bucket tab
-- from Availability. Unexpected bucket values flag an import misconfiguration.
SELECT fleet_bucket, COUNT(*) AS cnt
FROM fc_vehicle_statuses
GROUP BY fleet_bucket
ORDER BY cnt DESC;

-- COE warranty warning — COE expiring within the next 6 months.
-- Not a defect, but surfaced here for ops review before cutover sign-off.
SELECT vehicle_number, coe_expiry_date
FROM fc_vehicles
WHERE coe_expiry_date IS NOT NULL
  AND coe_expiry_date < DATEADD(MONTH, 6, GETDATE());
GO


-- ============================================================================
-- 2. FK ORPHAN DETECTION
-- ----------------------------------------------------------------------------
-- Every query in this section MUST return 0. A non-zero count means a child
-- row references a parent that does not exist — either the parent was
-- filtered out during import or the FK value was mis-mapped.
-- ============================================================================

PRINT '----- 2. FK Orphans (each query must return 0) -----';
GO

-- VehicleStatus.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_vehicle_statuses
FROM fc_vehicle_statuses s
LEFT JOIN fc_vehicles v ON s.vehicle_id = v.id
WHERE v.id IS NULL;

-- VehicleStatus.job_id -> fc_jobs.id (nullable)
SELECT COUNT(*) AS orphaned_vehicle_status_jobs
FROM fc_vehicle_statuses s
LEFT JOIN fc_jobs j ON s.job_id = j.id
WHERE s.job_id IS NOT NULL AND j.id IS NULL;

-- VehicleServicing.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_vehicle_servicing
FROM fc_vehicle_servicing s
LEFT JOIN fc_vehicles v ON s.vehicle_id = v.id
WHERE v.id IS NULL;

-- WorkshopJob.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_workshop_job_vehicles
FROM fc_workshop_jobs w
LEFT JOIN fc_vehicles v ON w.vehicle_id = v.id
WHERE v.id IS NULL;

-- Job.source_vehicle_id -> fc_vehicles.id (nullable)
SELECT COUNT(*) AS orphaned_job_source_vehicles
FROM fc_jobs j
LEFT JOIN fc_vehicles v ON j.source_vehicle_id = v.id
WHERE j.source_vehicle_id IS NOT NULL AND v.id IS NULL;

-- Job.replacement_vehicle_id -> fc_vehicles.id (nullable)
SELECT COUNT(*) AS orphaned_job_replacement_vehicles
FROM fc_jobs j
LEFT JOIN fc_vehicles v ON j.replacement_vehicle_id = v.id
WHERE j.replacement_vehicle_id IS NOT NULL AND v.id IS NULL;

-- ReplacementAssignment.source_vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_assignment_source
FROM fc_replacement_assignments a
LEFT JOIN fc_vehicles v ON a.source_vehicle_id = v.id
WHERE v.id IS NULL;

-- ReplacementAssignment.replacement_vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_assignment_replacement
FROM fc_replacement_assignments a
LEFT JOIN fc_vehicles v ON a.replacement_vehicle_id = v.id
WHERE v.id IS NULL;

-- LtaInspection.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_lta_inspections
FROM fc_lta_inspections l
LEFT JOIN fc_vehicles v ON l.vehicle_id = v.id
WHERE v.id IS NULL;

-- AccidentCase.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_accident_cases
FROM fc_accident_cases a
LEFT JOIN fc_vehicles v ON a.vehicle_id = v.id
WHERE v.id IS NULL;

-- VepRecord.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_vep_records
FROM fc_vep_records r
LEFT JOIN fc_vehicles v ON r.vehicle_id = v.id
WHERE v.id IS NULL;

-- ObuRecord.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_obu_records
FROM fc_obu_records r
LEFT JOIN fc_vehicles v ON r.vehicle_id = v.id
WHERE v.id IS NULL;

-- RecallCampaign.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_recall_campaigns
FROM fc_recall_campaigns r
LEFT JOIN fc_vehicles v ON r.vehicle_id = v.id
WHERE v.id IS NULL;

-- AvpRecord.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_avp_records
FROM fc_avp_records r
LEFT JOIN fc_vehicles v ON r.vehicle_id = v.id
WHERE v.id IS NULL;

-- VehicleKeyRecord.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_vehicle_keys
FROM fc_vehicle_keys k
LEFT JOIN fc_vehicles v ON k.vehicle_id = v.id
WHERE v.id IS NULL;

-- FmpRecord.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_fmp_records
FROM fc_fmp_records f
LEFT JOIN fc_vehicles v ON f.vehicle_id = v.id
WHERE v.id IS NULL;

-- AdBlueUsage.vehicle_id -> fc_vehicles.id
-- AdBlueUsage.vehicle_id must reference fc_vehicles.id or be NULL.
SELECT COUNT(*) AS orphaned_ad_blue_usage
FROM ad_blue_usage a
LEFT JOIN fc_vehicles v ON a.vehicle_id = v.id
WHERE a.vehicle_id IS NOT NULL AND v.id IS NULL;

-- SparePartHold.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_spare_part_holds
FROM spare_part_hold h
LEFT JOIN fc_vehicles v ON h.vehicle_id = v.id
WHERE v.id IS NULL;

-- ServicingCannotMissRule.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_cannot_miss_rules
FROM servicing_cannot_miss_rule r
LEFT JOIN fc_vehicles v ON r.vehicle_id = v.id
WHERE v.id IS NULL;

-- VehicleCampaign.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_vehicle_campaigns
FROM vehicle_campaign c
LEFT JOIN fc_vehicles v ON c.vehicle_id = v.id
WHERE v.id IS NULL;

-- ManpowerPlan.vehicle_id -> fc_vehicles.id (nullable; crew-only rows allowed)
SELECT COUNT(*) AS orphaned_manpower_plans
FROM manpower_plan m
LEFT JOIN fc_vehicles v ON m.vehicle_id = v.id
WHERE m.vehicle_id IS NOT NULL AND v.id IS NULL;

-- VehicleEvent.vehicle_id -> fc_vehicles.id
SELECT COUNT(*) AS orphaned_vehicle_events
FROM fc_vehicle_events e
LEFT JOIN fc_vehicles v ON e.vehicle_id = v.id
WHERE v.id IS NULL;
GO


-- ============================================================================
-- 3. NULL-IN-REQUIRED-COLUMN
-- ----------------------------------------------------------------------------
-- Each query must return 0. These detect rows where a NOT NULL field at the
-- ORM level somehow ended up NULL at the DB level — a clear import defect.
-- ============================================================================

PRINT '----- 3. NULL in required columns (each query must return 0) -----';
GO

-- fc_vehicles: vehicle_number, model, fleet_source are required.
SELECT COUNT(*) AS null_vehicle_number FROM fc_vehicles WHERE vehicle_number IS NULL;
SELECT COUNT(*) AS null_model          FROM fc_vehicles WHERE model IS NULL;
SELECT COUNT(*) AS null_fleet_source   FROM fc_vehicles WHERE fleet_source IS NULL;

-- fc_vehicle_statuses: vehicle_id, code, source, is_current, effective_at required.
SELECT COUNT(*) AS null_status_vehicle_id FROM fc_vehicle_statuses WHERE vehicle_id IS NULL;
SELECT COUNT(*) AS null_status_code       FROM fc_vehicle_statuses WHERE code IS NULL;

-- fc_replacement_assignments: source/replacement vehicle ids, status required.
SELECT COUNT(*) AS null_assignment_source
FROM fc_replacement_assignments WHERE source_vehicle_id IS NULL;
SELECT COUNT(*) AS null_assignment_replacement
FROM fc_replacement_assignments WHERE replacement_vehicle_id IS NULL;

-- fc_jobs: job_type, status, title required.
SELECT COUNT(*) AS null_job_type   FROM fc_jobs WHERE job_type IS NULL;
SELECT COUNT(*) AS null_job_title  FROM fc_jobs WHERE title IS NULL;

-- fc_workshop_jobs: vehicle_id, workshop_name required.
SELECT COUNT(*) AS null_workshop_vehicle FROM fc_workshop_jobs WHERE vehicle_id IS NULL;
SELECT COUNT(*) AS null_workshop_name    FROM fc_workshop_jobs WHERE workshop_name IS NULL;

-- LTA / Accident / VEP / OBU / VKeys / AVP / FMP / Recall:
-- vehicle_id + vehicle_number always required.
SELECT COUNT(*) AS null_lta_vehicle_id
FROM fc_lta_inspections WHERE vehicle_id IS NULL OR vehicle_number IS NULL;

SELECT COUNT(*) AS null_accident_vehicle_id
FROM fc_accident_cases WHERE vehicle_id IS NULL OR vehicle_number IS NULL;

SELECT COUNT(*) AS null_vep_vehicle_id
FROM fc_vep_records WHERE vehicle_id IS NULL OR vehicle_number IS NULL;

SELECT COUNT(*) AS null_obu_vehicle_id
FROM fc_obu_records WHERE vehicle_id IS NULL OR vehicle_number IS NULL;

SELECT COUNT(*) AS null_vkeys_vehicle_id
FROM fc_vehicle_keys WHERE vehicle_id IS NULL OR vehicle_number IS NULL;

SELECT COUNT(*) AS null_avp_vehicle_id
FROM fc_avp_records WHERE vehicle_id IS NULL OR vehicle_number IS NULL;

SELECT COUNT(*) AS null_fmp_vehicle_id
FROM fc_fmp_records WHERE vehicle_id IS NULL OR vehicle_number IS NULL;

SELECT COUNT(*) AS null_recall_vehicle_id
FROM fc_recall_campaigns WHERE vehicle_id IS NULL OR vehicle_number IS NULL;

-- CceAssignment: sales is required.
SELECT COUNT(*) AS null_cce_sales FROM fc_cce_assignments WHERE sales IS NULL;

-- AdBlueUsage: vehicle_number required even when vehicle_id is nullable.
SELECT COUNT(*) AS null_adblue_vehicle_number FROM ad_blue_usage WHERE vehicle_number IS NULL;

-- SparePartHold / CannotMiss / VehicleCampaign: vehicle_id + vehicle_number required.
SELECT COUNT(*) AS null_sph_ids
FROM spare_part_hold WHERE vehicle_id IS NULL OR vehicle_number IS NULL;

SELECT COUNT(*) AS null_cannot_miss_ids
FROM servicing_cannot_miss_rule WHERE vehicle_id IS NULL OR vehicle_number IS NULL OR rule_name IS NULL;

SELECT COUNT(*) AS null_campaign_ids
FROM vehicle_campaign WHERE vehicle_id IS NULL OR vehicle_number IS NULL OR campaign_name IS NULL;

-- ManpowerPlan: driver_name required.
SELECT COUNT(*) AS null_manpower_driver FROM manpower_plan WHERE driver_name IS NULL;

-- ReplacementPool: vehicle_number required.
SELECT COUNT(*) AS null_pool_vehicle_number
FROM fc_replacement_pool WHERE vehicle_number IS NULL;

-- Bookings: assetnum and customer_name required.
SELECT COUNT(*) AS null_booking_assetnum
FROM bookings WHERE assetnum IS NULL OR customer_name IS NULL;

-- VehicleEvent: vehicle_id, event_type, event_summary required.
SELECT COUNT(*) AS null_event_fields
FROM fc_vehicle_events
WHERE vehicle_id IS NULL OR event_type IS NULL OR event_summary IS NULL;
GO


-- ============================================================================
-- 4. DUPLICATE DETECTION
-- ----------------------------------------------------------------------------
-- Each query must return 0 rows (or only the header). Any row returned means
-- a unique key is violated — almost always a re-run of the import without a
-- truncate, or a duplicate in the source Excel.
-- ============================================================================

PRINT '----- 4. Duplicates (each query must return 0 rows) -----';
GO

-- fc_vehicles.vehicle_number is @unique per the Prisma schema.
SELECT vehicle_number, COUNT(*) AS cnt
FROM fc_vehicles
GROUP BY vehicle_number
HAVING COUNT(*) > 1;

-- fc_vehicles.external_id is optional but should be unique where present.
SELECT external_id, COUNT(*) AS cnt
FROM fc_vehicles
WHERE external_id IS NOT NULL
GROUP BY external_id
HAVING COUNT(*) > 1;

-- Only one "current" status per vehicle at any given time.
SELECT vehicle_id, COUNT(*) AS current_count
FROM fc_vehicle_statuses
WHERE is_current = 1
GROUP BY vehicle_id
HAVING COUNT(*) > 1;

-- Users.email is @unique.
SELECT email, COUNT(*) AS cnt
FROM users
GROUP BY email
HAVING COUNT(*) > 1;

-- Only one override per vehicle (unique FK).
SELECT vehicle_id, COUNT(*) AS cnt
FROM fc_vehicle_overrides
GROUP BY vehicle_id
HAVING COUNT(*) > 1;

-- WorkshopJob work_order_number should be unique when present.
SELECT work_order_number, COUNT(*) AS cnt
FROM fc_workshop_jobs
WHERE work_order_number IS NOT NULL
GROUP BY work_order_number
HAVING COUNT(*) > 1;

-- Job external_reference should be unique when present.
SELECT external_reference, COUNT(*) AS cnt
FROM fc_jobs
WHERE external_reference IS NOT NULL
GROUP BY external_reference
HAVING COUNT(*) > 1;

-- One LTA row per vehicle expected.
SELECT vehicle_id, COUNT(*) AS cnt
FROM fc_lta_inspections
GROUP BY vehicle_id
HAVING COUNT(*) > 1;

-- One VEP row per vehicle expected.
SELECT vehicle_id, COUNT(*) AS cnt
FROM fc_vep_records
GROUP BY vehicle_id
HAVING COUNT(*) > 1;

-- One VKeys row per vehicle expected.
SELECT vehicle_id, COUNT(*) AS cnt
FROM fc_vehicle_keys
GROUP BY vehicle_id
HAVING COUNT(*) > 1;

-- One AVP row per vehicle expected.
SELECT vehicle_id, COUNT(*) AS cnt
FROM fc_avp_records
GROUP BY vehicle_id
HAVING COUNT(*) > 1;

-- One FMP row per vehicle expected.
SELECT vehicle_id, COUNT(*) AS cnt
FROM fc_fmp_records
GROUP BY vehicle_id
HAVING COUNT(*) > 1;

-- ReplacementPool vehicle_number should be unique (one pool entry per vehicle).
SELECT vehicle_number, COUNT(*) AS cnt
FROM fc_replacement_pool
GROUP BY vehicle_number
HAVING COUNT(*) > 1;

-- MxAccidentNo unique where present (accident cases).
SELECT mx_accident_no, COUNT(*) AS cnt
FROM fc_accident_cases
WHERE mx_accident_no IS NOT NULL
GROUP BY mx_accident_no
HAVING COUNT(*) > 1;
GO


-- ============================================================================
-- 5. DATA QUALITY SPOT CHECKS
-- ----------------------------------------------------------------------------
-- Catches common Excel-import defects: bad serial-date conversions,
-- "#N/A" / "#REF!" strings leaking in, empty strings where NULL was expected,
-- and known low-cardinality columns.
-- ============================================================================

PRINT '----- 5. Data Quality Spot Checks -----';
GO

-- Dates in the year 1900 (bad Excel serial conversion).
SELECT vehicle_number, master_synced_at
FROM fc_vehicles
WHERE master_synced_at IS NOT NULL AND YEAR(master_synced_at) < 1990;

-- Workshop job check-in date before 1990 or in the far future.
SELECT id, vehicle_id, checked_in_at
FROM fc_workshop_jobs
WHERE checked_in_at IS NOT NULL
  AND (YEAR(checked_in_at) < 1990 OR YEAR(checked_in_at) > YEAR(GETDATE()) + 2);

-- Replacement assignments with assigned_at in 1900.
SELECT id, source_vehicle_id, assigned_at
FROM fc_replacement_assignments
WHERE YEAR(assigned_at) < 1990;

-- AdBlueUsage.fill_date in 1900 or in the future.
SELECT id, vehicle_number, fill_date
FROM ad_blue_usage
WHERE fill_date IS NOT NULL
  AND (YEAR(fill_date) < 1990 OR fill_date > DATEADD(day, 1, GETDATE()));

-- Literal '#N/A' / '#REF!' / '#DIV/0!' strings leaked in (fc_vehicles).
SELECT vehicle_number, model, customer_name
FROM fc_vehicles
WHERE customer_name LIKE '#%'
   OR model          LIKE '#%'
   OR location       LIKE '#%'
   OR workshop_preference LIKE '#%'
   OR cce_owner      LIKE '#%';

-- Same check across CCE-owned domain tables.
SELECT 'fc_lta_inspections' AS tbl, vehicle_number
FROM fc_lta_inspections WHERE status LIKE '#%' OR remarks LIKE '#%'
UNION ALL
SELECT 'fc_accident_cases', vehicle_number
FROM fc_accident_cases
WHERE cce LIKE '#%' OR customer LIKE '#%' OR workshop LIKE '#%'
UNION ALL
SELECT 'fc_recall_campaigns', vehicle_number
FROM fc_recall_campaigns WHERE cce LIKE '#%' OR recall_details LIKE '#%';

-- Empty string vs NULL (fc_vehicles.customer_name).
-- Should return 0 — imports must coerce '' to NULL.
SELECT COUNT(*) AS empty_string_customer_name
FROM fc_vehicles
WHERE LTRIM(RTRIM(customer_name)) = '';

-- Empty string vs NULL (VehicleOverride.notes).
SELECT COUNT(*) AS empty_string_override_notes
FROM fc_vehicle_overrides
WHERE LTRIM(RTRIM(notes)) = '';

-- Replacement pool customer column — expected mostly NULL per audit
-- (vehicles are available unless currently assigned).
SELECT
    SUM(CASE WHEN current_customer IS NULL THEN 1 ELSE 0 END) AS null_customer,
    SUM(CASE WHEN current_customer IS NOT NULL THEN 1 ELSE 0 END) AS has_customer,
    COUNT(*) AS total
FROM fc_replacement_pool;

-- Vehicles with impossible mileage (negative or > 2,000,000 km).
SELECT COUNT(*) AS bad_mileage_pool
FROM fc_replacement_pool
WHERE mileage IS NOT NULL AND (mileage < 0 OR mileage > 2000000);

-- Workshop mileage-in greater than mileage-out (should be 0 rows).
SELECT id, vehicle_id, mileage_in, mileage_out
FROM fc_workshop_jobs
WHERE mileage_in IS NOT NULL
  AND mileage_out IS NOT NULL
  AND mileage_in > mileage_out;

-- Accident "days in workshop" must be non-negative.
SELECT id, vehicle_number, days_in_workshop
FROM fc_accident_cases
WHERE days_in_workshop IS NOT NULL AND days_in_workshop < 0;

-- Malformed vehicle numbers (Singapore plates are letters+digits+letter,
-- length 5-9 after removing spaces). Report rows that don't match.
SELECT vehicle_number
FROM fc_vehicles
WHERE LEN(REPLACE(vehicle_number, ' ', '')) NOT BETWEEN 4 AND 12;

-- Fleet source distribution — expect FABRIC, FMS, MANUAL, or similar.
-- Unexpected values flag an import misconfiguration.
SELECT fleet_source, COUNT(*) AS cnt
FROM fc_vehicles
GROUP BY fleet_source
ORDER BY cnt DESC;

-- Status code distribution — expect a small closed set.
SELECT code, COUNT(*) AS cnt
FROM fc_vehicle_statuses
WHERE is_current = 1
GROUP BY code
ORDER BY cnt DESC;

-- Detailing job time-slot sanity: slots should be in a known set.
SELECT DISTINCT job_timing
FROM fc_detailing_jobs
ORDER BY job_timing;

-- ManpowerPlan shift dates outside the import month are suspicious.
SELECT shift_date, COUNT(*) AS cnt
FROM manpower_plan
WHERE shift_date IS NOT NULL
GROUP BY shift_date
ORDER BY shift_date;
GO


-- ============================================================================
-- 6. CROSS-TABLE CONSISTENCY
-- ----------------------------------------------------------------------------
-- Each query must return 0 rows.
-- ============================================================================

PRINT '----- 6. Cross-Table Consistency -----';
GO

-- Every WorkshopJob should have a corresponding Vehicle.
SELECT w.id
FROM fc_workshop_jobs w
LEFT JOIN fc_vehicles v ON v.id = w.vehicle_id
WHERE v.id IS NULL;

-- Every Job.source_vehicle_id should resolve (when present).
SELECT j.id
FROM fc_jobs j
LEFT JOIN fc_vehicles v ON v.id = j.source_vehicle_id
WHERE j.source_vehicle_id IS NOT NULL AND v.id IS NULL;

-- Every VehicleStatus flagged is_current=1 should have no later status
-- for the same vehicle also flagged is_current=1 (guard against drift).
SELECT s1.vehicle_id, COUNT(*) AS dup_current
FROM fc_vehicle_statuses s1
WHERE s1.is_current = 1
GROUP BY s1.vehicle_id
HAVING COUNT(*) > 1;

-- WorkshopJob.job_id must resolve to a Job if set.
SELECT w.id
FROM fc_workshop_jobs w
LEFT JOIN fc_jobs j ON j.id = w.job_id
WHERE w.job_id IS NOT NULL AND j.id IS NULL;

-- ReplacementAssignment.job_id must resolve if set.
SELECT a.id
FROM fc_replacement_assignments a
LEFT JOIN fc_jobs j ON j.id = a.job_id
WHERE a.job_id IS NOT NULL AND j.id IS NULL;

-- ReplacementAssignment source != replacement (a vehicle cannot replace itself).
SELECT id, source_vehicle_id
FROM fc_replacement_assignments
WHERE source_vehicle_id = replacement_vehicle_id;

-- Job scheduled_end_at must not be before scheduled_start_at.
SELECT id, scheduled_start_at, scheduled_end_at
FROM fc_jobs
WHERE scheduled_start_at IS NOT NULL
  AND scheduled_end_at   IS NOT NULL
  AND scheduled_end_at   < scheduled_start_at;

-- VehicleServicing.next_service_date must not be before last_service_date.
SELECT id, vehicle_id, last_service_date, next_service_date
FROM fc_vehicle_servicing
WHERE last_service_date IS NOT NULL
  AND next_service_date IS NOT NULL
  AND next_service_date < last_service_date;

-- ReplacementPool.vehicle_number should exist in fc_vehicles.vehicle_number
-- (soft check — pool is orphan SQL, may lag Vehicle master).
SELECT p.vehicle_number
FROM fc_replacement_pool p
LEFT JOIN fc_vehicles v ON v.vehicle_number = p.vehicle_number
WHERE v.vehicle_number IS NULL;

-- Bookings.assetnum should map to fc_vehicles.vehicle_number for rented assets
-- (soft check — some historical bookings may reference retired vehicles).
SELECT TOP 100 b.id, b.assetnum, b.customer_name
FROM bookings b
LEFT JOIN fc_vehicles v ON v.vehicle_number = b.assetnum
WHERE v.vehicle_number IS NULL
ORDER BY b.created_at DESC;

-- ManpowerPlan: 31 days x 4 categories x 2 types (projected/actual) = ~248 rows.
-- Report how close we got.
SELECT COUNT(DISTINCT shift_date) AS distinct_days,
       COUNT(DISTINCT activity_type) AS distinct_categories,
       COUNT(*) AS total_rows
FROM manpower_plan;

-- VehicleEvent integrity: every event.job_id (if present) must resolve.
SELECT e.id
FROM fc_vehicle_events e
LEFT JOIN fc_jobs j ON j.id = e.job_id
WHERE e.job_id IS NOT NULL AND j.id IS NULL;
GO


-- ============================================================================
-- 7. SIGN-OFF SAMPLE QUERIES
-- ----------------------------------------------------------------------------
-- 20 rows each for CCE / Traffic / Workshop / Replacements spot checks.
-- Ops reads these by eye to sanity-check the most recently touched rows
-- before signing off on the import.
-- ============================================================================

PRINT '----- 7. Sign-Off Samples (eyeball top 20 of each) -----';
GO

-- Most recently updated vehicles (master table, eyeball for CCE/Fleet).
SELECT TOP 20 *
FROM fc_vehicles
ORDER BY updated_at DESC;

-- Most recently synced vehicles (verifies the sync pipeline is healthy).
SELECT TOP 20 vehicle_number, model, fleet_source, master_synced_at
FROM fc_vehicles
WHERE master_synced_at IS NOT NULL
ORDER BY master_synced_at DESC;

-- Replacement pool — latest pool state, eyeball for Replacements ops.
SELECT TOP 20 *
FROM fc_replacement_pool
ORDER BY updated_at DESC;

-- Active replacements — non-closed assignments, eyeball for Traffic.
SELECT TOP 20 *
FROM fc_replacement_assignments
WHERE status NOT IN ('CLOSED', 'CANCELLED', 'COMPLETED')
ORDER BY assigned_at DESC;

-- Detailing jobs — most recent, eyeball for Detailing desk.
SELECT TOP 20 *
FROM fc_detailing_jobs
ORDER BY job_timing DESC;

-- Workshop — most recently checked-in jobs, eyeball for Workshop.
SELECT TOP 20 *
FROM fc_workshop_jobs
ORDER BY checked_in_at DESC;

-- Open workshop jobs only (still in the shop).
SELECT TOP 20 *
FROM fc_workshop_jobs
WHERE completed_at IS NULL
ORDER BY checked_in_at DESC;

-- Most recent accidents, eyeball for Claims / CCE.
SELECT TOP 20 *
FROM fc_accident_cases
ORDER BY updated_at DESC;

-- LTA inspections due soonest, eyeball for Compliance.
SELECT TOP 20 *
FROM fc_lta_inspections
WHERE inspection_due_date IS NOT NULL
ORDER BY inspection_due_date ASC;

-- Spare parts still on hold.
SELECT TOP 20 *
FROM spare_part_hold
WHERE received_at IS NULL
ORDER BY ordered_at DESC;

-- AdBlue usage latest entries.
SELECT TOP 20 *
FROM ad_blue_usage
ORDER BY fill_date DESC;

-- Cannot-miss servicing rules coming due next.
SELECT TOP 20 *
FROM servicing_cannot_miss_rule
WHERE active = 1 AND next_due_at IS NOT NULL
ORDER BY next_due_at ASC;

-- Vehicle campaigns most recently enrolled.
SELECT TOP 20 *
FROM vehicle_campaign
ORDER BY enrolled_at DESC;

-- Manpower plan today onwards.
SELECT TOP 20 *
FROM manpower_plan
WHERE shift_date >= CAST(GETDATE() AS DATE)
ORDER BY shift_date ASC, driver_name ASC;

-- Latest vehicle events — eyeball for audit trail health.
SELECT TOP 20 *
FROM fc_vehicle_events
ORDER BY occurred_at DESC;

-- Bookings most recent.
SELECT TOP 20 *
FROM bookings
ORDER BY created_at DESC;

-- Rental agreements most recently started — eyeball for Rental ops.
SELECT TOP 20 *
FROM fc_rental_agreements
ORDER BY start_date DESC;
GO


-- ============================================================================
-- END OF VALIDATION QUERIES
-- ----------------------------------------------------------------------------
-- Sign-off checklist:
--   [ ] Section 1 row counts within expected ranges
--   [ ] Section 2 FK orphans all return 0
--   [ ] Section 3 NULL-in-required all return 0
--   [ ] Section 4 duplicate detection all return 0 rows
--   [ ] Section 5 data-quality issues investigated or accepted
--   [ ] Section 6 cross-table consistency all return 0 rows
--   [ ] Section 7 sample rows reviewed by CCE / Traffic / Workshop desks
-- ============================================================================

PRINT '===== Validation complete =====';
GO
