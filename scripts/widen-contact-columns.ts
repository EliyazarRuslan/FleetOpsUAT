/**
 * Idempotent migration: widen the customer contact columns to NVARCHAR(255)
 * so one field can hold several numbers ("91234567 / 81234567", see
 * src/lib/contacts.ts).
 *
 *   fc_detailing_jobs.contact_number    50 → 255
 *   fc_breakdown_cases.customer_phone   50 → 255  (replicated from the job)
 *   detailing_reports.contact_number    50 → 255  (mobile report copy)
 *
 * Run: npx tsx scripts/widen-contact-columns.ts
 * Safe to re-run: each ALTER is skipped when the column is already ≥ 255.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

const TARGETS: Array<[table: string, column: string]> = [
  ['fc_detailing_jobs', 'contact_number'],
  ['fc_breakdown_cases', 'customer_phone'],
  ['detailing_reports', 'contact_number'],
];

async function main() {
  const pool = await getPool();
  for (const [table, column] of TARGETS) {
    await pool.request().query(`
      IF EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('${table}') AND name = '${column}' AND max_length BETWEEN 1 AND 508
      )
      BEGIN
        ALTER TABLE ${table} ALTER COLUMN ${column} NVARCHAR(255) NULL;
        PRINT '${table}.${column} widened to NVARCHAR(255)';
      END
      ELSE
        PRINT '${table}.${column} already wide enough (or missing)';
    `);
    console.log(`[migrate] ${table}.${column} ensured`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[migrate] failed:', err);
    process.exit(1);
  });
