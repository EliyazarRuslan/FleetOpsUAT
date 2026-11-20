/**
 * Idempotent migration for the Maximo work-order sync (spec 2026-11-20 §4):
 * creates fc_maximo_work_orders and fc_maximo_sync_log with their indexes.
 * Requires scripts/add-vendor-portal.ts to have run first (prerequisite guard).
 * Every statement is guarded, so re-runs are safe; nothing existing is altered,
 * updated or dropped. There is no seed step.
 *
 * Dry run (default): lists the statements and reads whether the schema is
 *                    already present (read pool) — changes nothing.
 * Apply:             npx tsx scripts/add-maximo-sync.ts --apply
 * PROD:              npx tsx scripts/add-maximo-sync.ts --print-tsql   (T-SQL for SSMS; no DB connection)
 *                    Run the printed script with SQLCMD mode ON so `:on error exit`
 *                    stops it at a failed prerequisite guard.
 *
 * Needs explicit sign-off per environment (AGENTS.md → Migrations).
 * PROD: --print-tsql → SSMS.
 */
import { MAXIMO_SYNC_DDL, maximoSyncTsql } from '../src/server/maximo/schema';

const label = (statement: string) => statement.replace(/\s+/g, ' ').trim().slice(0, 90);

async function dryRun() {
  MAXIMO_SYNC_DDL.forEach((s, i) => console.log(`[dry-run] ${String(i + 1).padStart(2)} ${label(s)}`));
  const { getReadPool } = await import('../src/lib/db');
  const { hasMaximoSyncSchema } = await import('../src/server/maximo/schema');
  const pool = await getReadPool();
  try {
    const ready = await hasMaximoSyncSchema(pool);
    console.log(ready ? 'Schema already present.' : 'Schema not (fully) present.');
  } finally {
    await pool.close();
  }
  console.log('Dry run only — re-run with --apply to write.');
}

async function apply() {
  const { getPool } = await import('../src/lib/db');
  const pool = await getPool();
  try {
    for (const statement of MAXIMO_SYNC_DDL) {
      await pool.request().query(statement);
      console.log(`✓ ${label(statement)}`);
    }
  } finally {
    await pool.close();
  }
}

async function main() {
  // --print-tsql must open no connection: handled before any env load or db import.
  if (process.argv.includes('--print-tsql')) {
    console.log(maximoSyncTsql());
    return;
  }
  const dotenv = (await import('dotenv')).default;
  dotenv.config({ path: '.env.local' });
  dotenv.config({ path: '.env' });
  await (process.argv.includes('--apply') ? apply() : dryRun());
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
