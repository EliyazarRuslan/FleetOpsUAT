/**
 * Idempotent migration: split the incentive-type catalogue by table.
 *
 * The Employee Monthly Time Record renders two incentive tables (DETAILING /
 * RECOVERY), but fc_timesheet_incentive_types was one flat list. Adds
 * `category` (existing rows → DETAILING), re-keys the unique constraint to
 * (category, label), and seeds the RECOVERY list the CCE team specified:
 *   1. Breakdown incentives
 *   2. Breakdown Job (Office Hour)
 *   3. Breakdown Job (After Office)
 *
 * Run: npx tsx scripts/add-incentive-types-category.ts
 * Safe to re-run: every step is guarded.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.columns
      WHERE object_id = OBJECT_ID('fc_timesheet_incentive_types') AND name = 'category'
    )
    BEGIN
      ALTER TABLE fc_timesheet_incentive_types
        ADD category NVARCHAR(20) NOT NULL CONSTRAINT DF_fc_ts_inc_type_category DEFAULT 'DETAILING';
      PRINT 'category column added';
    END
    ELSE
      PRINT 'category column already exists';
  `);

  // Unique per (category, label) instead of label alone — the same label may
  // legitimately exist on both tables.
  await pool.request().query(`
    IF EXISTS (
      SELECT 1 FROM sys.key_constraints
      WHERE name = 'UQ_fc_ts_inc_type' AND parent_object_id = OBJECT_ID('fc_timesheet_incentive_types')
    )
    BEGIN
      ALTER TABLE fc_timesheet_incentive_types DROP CONSTRAINT UQ_fc_ts_inc_type;
      PRINT 'dropped UQ_fc_ts_inc_type';
    END
    IF NOT EXISTS (
      SELECT 1 FROM sys.key_constraints
      WHERE name = 'UQ_fc_ts_inc_type_cat_label' AND parent_object_id = OBJECT_ID('fc_timesheet_incentive_types')
    )
    BEGIN
      ALTER TABLE fc_timesheet_incentive_types
        ADD CONSTRAINT UQ_fc_ts_inc_type_cat_label UNIQUE (category, label);
      PRINT 'added UQ_fc_ts_inc_type_cat_label';
    END
  `);

  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM fc_timesheet_incentive_types WHERE category = 'RECOVERY')
    BEGIN
      INSERT INTO fc_timesheet_incentive_types (category, label, seq) VALUES
        (N'RECOVERY', N'Breakdown incentives', 1),
        (N'RECOVERY', N'Breakdown Job (Office Hour)', 2),
        (N'RECOVERY', N'Breakdown Job (After Office)', 3);
      PRINT 'RECOVERY types seeded';
    END
    ELSE
      PRINT 'RECOVERY types already present';
  `);

  console.log('[migrate] fc_timesheet_incentive_types.category ensured');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[migrate] failed:', err);
    process.exit(1);
  });
