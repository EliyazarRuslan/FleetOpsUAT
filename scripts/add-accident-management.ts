/**
 * Idempotent migration for Accident Management (spec 2026-10-23 §3):
 * extends fc_accident_cases (incident no., status, severity, typed timeline,
 * insurance, links) and creates fc_accident_incident_counters,
 * fc_accident_costs, fc_accident_reports, fc_accident_events and
 * fc_accident_attachments. Every statement is guarded, so re-runs are safe;
 * nothing existing is altered, updated or dropped.
 *
 * Dry run (default): lists the statements and reads whether the schema is
 *                    already present — writes nothing.
 * Apply:             npx tsx scripts/add-accident-management.ts --apply
 * PROD:              npx tsx scripts/add-accident-management.ts --print-tsql   (T-SQL for SSMS; no DB connection)
 *
 * Needs explicit sign-off per environment (AGENTS.md → Migrations).
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { ACCIDENT_MANAGEMENT_DDL } from '../src/server/accidents/schema';

const label = (statement: string) => statement.replace(/\s+/g, ' ').trim().slice(0, 90);

async function dryRun() {
  ACCIDENT_MANAGEMENT_DDL.forEach((s, i) => console.log(`[dry-run] ${String(i + 1).padStart(2)} ${label(s)}`));
  const { getReadPool } = await import('../src/lib/db');
  const { hasAccidentManagementSchema } = await import('../src/server/accidents/schema');
  const pool = await getReadPool();
  try {
    const ready = await hasAccidentManagementSchema(pool);
    console.log(ready ? 'Schema already present — --apply would be a no-op.' : 'Schema not (fully) present.');
  } finally {
    await pool.close();
  }
  console.log('Dry run only — re-run with --apply to write.');
}

async function apply() {
  const { getPool } = await import('../src/lib/db');
  const pool = await getPool();
  try {
    for (const statement of ACCIDENT_MANAGEMENT_DDL) {
      await pool.request().query(statement);
      console.log(`✓ ${label(statement)}`);
    }
  } finally {
    await pool.close();
  }
}

async function main() {
  if (process.argv.includes('--print-tsql')) {
    console.log(ACCIDENT_MANAGEMENT_DDL.map((s) => `${s}\nGO`).join('\n'));
    return;
  }
  await (process.argv.includes('--apply') ? apply() : dryRun());
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
