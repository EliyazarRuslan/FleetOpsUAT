-- Add Malaysia Excess + Windscreen Excess to fc_agreements.
-- Values are populated by the fabric customer import once source
-- column names are confirmed (see scripts/import-customers-fabric.ts).

IF COL_LENGTH('fc_agreements', 'malaysia_excess') IS NULL
  ALTER TABLE fc_agreements ADD malaysia_excess DECIMAL(12, 2) NULL;

IF COL_LENGTH('fc_agreements', 'windscreen_excess') IS NULL
  ALTER TABLE fc_agreements ADD windscreen_excess DECIMAL(12, 2) NULL;
