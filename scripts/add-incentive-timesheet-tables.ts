/**
 * Idempotent migration: tables behind the Incentives → Timesheet tab.
 *
 *   fc_employee_profiles     — payroll identity the mobile/web user tables lack
 *                              (employee code + department shown on the OT
 *                              timesheet header and its Excel export)
 *   fc_timesheet_adjustments — per-employee per-day manual figures that have no
 *                              mobile capture source (attach-out, limo transfer/
 *                              disposal, less-standby hours) plus optional
 *                              overrides of the derived day fields
 *
 * Keyed on email (lowercased at write time) — the one identity both the web
 * `users` and `mobile_users` tables share.
 *
 * Money columns are DECIMAL(12,2) SGD (house convention — never cents).
 *
 * Run: npx tsx scripts/add-incentive-timesheet-tables.ts
 * Safe to re-run: both CREATEs are guarded with OBJECT_ID checks.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF OBJECT_ID('fc_employee_profiles', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_employee_profiles (
        id INT IDENTITY(1,1) PRIMARY KEY,
        email NVARCHAR(255) NOT NULL,
        employee_code NVARCHAR(50) NULL,
        department NVARCHAR(100) NULL,
        updated_by_user_id INT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT UQ_fc_emp_profile_email UNIQUE (email)
      );
      PRINT 'fc_employee_profiles created';
    END
    ELSE
      PRINT 'fc_employee_profiles already exists';
  `);
  console.log('[migrate] fc_employee_profiles ensured');

  await pool.request().query(`
    IF OBJECT_ID('fc_timesheet_adjustments', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_timesheet_adjustments (
        id INT IDENTITY(1,1) PRIMARY KEY,
        email NVARCHAR(255) NOT NULL,
        work_date DATE NOT NULL,
        attach_out_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        limo_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        trips_amount_override DECIMAL(12,2) NULL,
        less_standby_hours DECIMAL(5,2) NOT NULL DEFAULT 0,
        start_override VARCHAR(5) NULL,
        end_override VARCHAR(5) NULL,
        remarks NVARCHAR(500) NULL,
        updated_by_user_id INT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT UQ_fc_ts_adj UNIQUE (email, work_date),
        CONSTRAINT CK_fc_ts_adj_nonneg CHECK (
          attach_out_amount >= 0 AND limo_amount >= 0 AND less_standby_hours >= 0
          AND (trips_amount_override IS NULL OR trips_amount_override >= 0)
        )
      );
      CREATE INDEX IX_fc_ts_adj_date ON fc_timesheet_adjustments (work_date);
      PRINT 'fc_timesheet_adjustments created';
    END
    ELSE
      PRINT 'fc_timesheet_adjustments already exists';
  `);
  console.log('[migrate] fc_timesheet_adjustments ensured');

  // Upgrade path: earlier runs created CK_fc_ts_adj_nonneg without the
  // trips_amount_override clause — rebuild it once.
  await pool.request().query(`
    IF EXISTS (
      SELECT 1 FROM sys.check_constraints
      WHERE name = 'CK_fc_ts_adj_nonneg'
        AND definition NOT LIKE '%trips_amount_override%'
    )
    BEGIN
      ALTER TABLE fc_timesheet_adjustments DROP CONSTRAINT CK_fc_ts_adj_nonneg;
      ALTER TABLE fc_timesheet_adjustments ADD CONSTRAINT CK_fc_ts_adj_nonneg CHECK (
        attach_out_amount >= 0 AND limo_amount >= 0 AND less_standby_hours >= 0
        AND (trips_amount_override IS NULL OR trips_amount_override >= 0)
      );
      PRINT 'CK_fc_ts_adj_nonneg rebuilt with trips_amount_override clause';
    END
  `);
  console.log('[migrate] CK_fc_ts_adj_nonneg ensured');

  // Sat Group (A/B) on the payroll identity — the Employee Monthly Time
  // Record header field.
  await pool.request().query(`
    IF COL_LENGTH('fc_employee_profiles', 'sat_group') IS NULL
    BEGIN
      ALTER TABLE fc_employee_profiles ADD sat_group NVARCHAR(10) NULL;
      PRINT 'fc_employee_profiles.sat_group added';
    END
    ELSE
      PRINT 'fc_employee_profiles.sat_group already exists';
  `);
  console.log('[migrate] fc_employee_profiles.sat_group ensured');

  // Monthly incentive rows (Employee Monthly Time Record top table) — CCE
  // picks the incentive type and keys the amounts, workshop/job-scope style.
  await pool.request().query(`
    IF OBJECT_ID('fc_timesheet_incentive_rows', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_timesheet_incentive_rows (
        id INT IDENTITY(1,1) PRIMARY KEY,
        email NVARCHAR(255) NOT NULL,
        period_month VARCHAR(7) NOT NULL,
        seq INT NOT NULL,
        incentive_type NVARCHAR(100) NOT NULL,
        amount_ccr DECIMAL(12,2) NULL,
        amount_admin DECIMAL(12,2) NULL,
        updated_by_user_id INT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT UQ_fc_ts_inc_row UNIQUE (email, period_month, seq)
      );
      CREATE INDEX IX_fc_ts_inc_period ON fc_timesheet_incentive_rows (period_month);
      PRINT 'fc_timesheet_incentive_rows created';
    END
    ELSE
      PRINT 'fc_timesheet_incentive_rows already exists';
  `);
  console.log('[migrate] fc_timesheet_incentive_rows ensured');

  // Admin-managed incentive-type catalogue behind the record sheet's type
  // dropdowns (Settings → Incentive Types), one list per table (DETAILING /
  // RECOVERY). Existing DBs get `category` via
  // scripts/add-incentive-types-category.ts.
  await pool.request().query(`
    IF OBJECT_ID('fc_timesheet_incentive_types', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_timesheet_incentive_types (
        id INT IDENTITY(1,1) PRIMARY KEY,
        category NVARCHAR(20) NOT NULL CONSTRAINT DF_fc_ts_inc_type_category DEFAULT 'DETAILING',
        label NVARCHAR(100) NOT NULL,
        seq INT NOT NULL DEFAULT 0,
        active BIT NOT NULL DEFAULT 1,
        updated_by_user_id INT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT UQ_fc_ts_inc_type_cat_label UNIQUE (category, label)
      );
      INSERT INTO fc_timesheet_incentive_types (category, label, seq) VALUES
        (N'DETAILING', N'$12/25 OT Trip', 1),
        (N'DETAILING', N'Detailing $2', 2),
        (N'DETAILING', N'$10 Daily WD Incentive', 3),
        (N'DETAILING', N'$20 Saturday Incentive', 4),
        (N'DETAILING', N'$2 Mobile Allowance', 5),
        (N'DETAILING', N'KPI Incentive $50', 6),
        (N'DETAILING', N'Part-Timer $14/Hr', 7),
        (N'RECOVERY', N'Breakdown incentives', 1),
        (N'RECOVERY', N'Breakdown Job (Office Hour)', 2),
        (N'RECOVERY', N'Breakdown Job (After Office)', 3);
      PRINT 'fc_timesheet_incentive_types created + seeded';
    END
    ELSE
      PRINT 'fc_timesheet_incentive_types already exists';
  `);
  console.log('[migrate] fc_timesheet_incentive_types ensured');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[migrate] failed:', err);
    process.exit(1);
  });
