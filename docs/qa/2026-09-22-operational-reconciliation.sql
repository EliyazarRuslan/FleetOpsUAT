-- Read-only review queries. Not executed by the remediation task.
-- Results are investigation candidates, never authorization for blanket repairs.

-- Historical reports with no runner claim row for their submitting user/job.
SELECT r.id AS report_id, r.detailing_job_id, r.mobile_user_id, r.submitted_at
FROM detailing_reports r
WHERE r.auto_claimed = 0 AND r.detailing_job_id IS NOT NULL
  AND (r.number_of_detail > 0 OR r.total_trip_allowance > 0 OR NULLIF(r.major_job_claim, '') IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM fc_runner_submissions c
    WHERE c.job_id = r.detailing_job_id AND c.mobile_user_id = r.mobile_user_id
  );

-- Return jobs whose dispatch was completed while the job remained ready to return.
SELECT j.id, d.mobile_user_id, d.completed_at
FROM fc_detailing_jobs j
JOIN fc_mobile_dispatches d ON d.case_id = j.id AND d.case_type = 'DETAILING'
WHERE j.status = 'READY_RETURN' AND d.status = 'COMPLETED';

-- Possible legacy inspection-to-service contamination. Equal dates can also be
-- legitimate: compare with the authoritative service history before correcting.
SELECT id, vehicle_no, last_servicing_date, next_servicing_date, lta_due_date
FROM fc_fleet_listing
WHERE last_servicing_date IS NULL AND next_servicing_date IS NOT NULL
  AND next_servicing_date = lta_due_date;
