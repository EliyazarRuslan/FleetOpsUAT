/**
 * Idempotent migration for pre-open readiness & QC sign-off (spec 2026-11-02
 * §9): creates fc_preopen_check_counters, fc_preopen_checks,
 * fc_preopen_actions and fc_preopen_events with their indexes. Every statement
 * is guarded, so re-runs are safe; nothing existing is altered, updated or
 * dropped. There is no seed step.
 *
 * Dry run (default): lists the statements and reads whether the schema is
 *                    already present (read pool) — writes nothing.
 * Apply:             npx tsx scripts/add-preopen-qc.ts --apply
 * PROD:              npx tsx scripts/add-preopen-qc.ts --print-tsql   (T-SQL for SSMS; no DB connection)
 *                    Run the printed script with SQLCMD mode ON so `:on error exit`
 *                    stops it at a failed prerequisite guard.
 *
 * Needs explicit sign-off per environment (AGENTS.md → Migrations).
 * PROD: --print-tsql → SSMS.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { PREOPEN_QC_DDL, preopenQcTsql } from '../src/server/preopen/schema';

const label = (statement: string) => statement.replace(/\s+/g, ' ').trim().slice(0, 90);

async function dryRun() {
  PREOPEN_QC_DDL.forEach((s, i) => console.log(`[dry-run] ${String(i + 1).padStart(2)} ${label(s)}`));
  const { getReadPool } = await import('../src/lib/db');
  const { hasPreopenQcSchema } = await import('../src/server/preopen/schema');
  const pool = await getReadPool();
  try {
    const ready = await hasPreopenQcSchema(pool);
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
    for (const statement of PREOPEN_QC_DDL) {
      await pool.request().query(statement);
      console.log(`✓ ${label(statement)}`);
    }
  } finally {
    await pool.close();
  }
}

async function main() {
  if (process.argv.includes('--print-tsql')) {
    console.log(preopenQcTsql());
    return;
  }
  await (process.argv.includes('--apply') ? apply() : dryRun());
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
