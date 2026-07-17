/**
 * Idempotent migration: add fc_detailing_jobs.workshop_scopes NVARCHAR(MAX)
 * NULL — JSON array of { workshop, scope } pairs powering the multi-entry
 * Workshop + Job Scope editor in the Detailing Planner. Legacy single-value
 * columns (send_to_workshop, job_scope) are kept in sync by the API for
 * exports and the table summary column.
 *
 * Run: npx tsx scripts/add-detailing-workshop-scopes.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.columns
      WHERE object_id = OBJECT_ID('fc_detailing_jobs') AND name = 'workshop_scopes'
    )
    BEGIN
      ALTER TABLE fc_detailing_jobs ADD workshop_scopes NVARCHAR(MAX) NULL;
    END
  `);
  console.log('fc_detailing_jobs.workshop_scopes ready.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
