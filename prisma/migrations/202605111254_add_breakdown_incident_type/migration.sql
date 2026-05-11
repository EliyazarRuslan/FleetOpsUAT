-- Add incident_type column to distinguish ACCIDENT vs BREAKDOWN recovery cases.
-- Chosen by CCE when clicking Recovery in Fleet Listing.
ALTER TABLE [breakdown_cases]
  ADD [incident_type] NVARCHAR(32) NULL;

-- Backfill existing rows: default to BREAKDOWN (recovery cases without
-- explicit type were treated as mechanical breakdowns historically).
UPDATE [breakdown_cases] SET [incident_type] = 'BREAKDOWN' WHERE [incident_type] IS NULL;
