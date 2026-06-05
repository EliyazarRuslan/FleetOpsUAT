-- Add missing JotForm-section columns to detailing_reports
-- Prisma model has number_of_detail, major_job_claim, total_trip_allowance
-- but earlier mobile_dispatch_and_detailing migration omitted them.

IF COL_LENGTH('detailing_reports', 'number_of_detail') IS NULL
BEGIN
    ALTER TABLE detailing_reports
        ADD number_of_detail INT NOT NULL CONSTRAINT df_detailing_reports_number_of_detail DEFAULT 1;
END;

IF COL_LENGTH('detailing_reports', 'major_job_claim') IS NULL
BEGIN
    ALTER TABLE detailing_reports
        ADD major_job_claim NVARCHAR(50) NULL;
END;

IF COL_LENGTH('detailing_reports', 'total_trip_allowance') IS NULL
BEGIN
    ALTER TABLE detailing_reports
        ADD total_trip_allowance INT NULL;
END;
