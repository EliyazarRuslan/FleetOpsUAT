/**
 * Adds the vehicle_expenses JSON column to detailing_reports and
 * fc_detailing_jobs — CCR-declared expenses (Petrol / EV Charging / ERP /
 * Car Park / Car Wash / Taxi/Grab) with amount, billable-to-customer,
 * CCR-claim flags and receipt photo URLs.
 *
 * Idempotent — safe to re-run.
 *
 *   npx tsx scripts/add-vehicle-expenses-columns.ts
 */
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  for (const table of ['detailing_reports', 'fc_detailing_jobs']) {
    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('${table}') AND name = 'vehicle_expenses'
      )
      BEGIN
        ALTER TABLE ${table} ADD vehicle_expenses NVARCHAR(MAX) NULL;
        PRINT '${table}.vehicle_expenses added';
      END
      ELSE
        PRINT '${table}.vehicle_expenses already exists';
    `);
    console.log(`[migrate] ${table}.vehicle_expenses ensured`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[migrate] failed:', err);
    process.exit(1);
  });
