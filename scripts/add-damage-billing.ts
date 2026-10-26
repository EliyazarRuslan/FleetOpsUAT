/**
 * Idempotent migration for close-rental damage billing (spec 2026-10-26 §5):
 * creates fc_damage_rates, fc_damage_assessments, fc_damage_assessment_lines
 * and fc_damage_assessment_counters. Every statement is guarded, so re-runs
 * are safe; nothing existing is altered, updated or dropped.
 *
 * Dry run (default): lists the statements and reads whether the schema is
 *                    already present — writes nothing.
 * Apply:             npx tsx scripts/add-damage-billing.ts --apply
 * PROD:              npx tsx scripts/add-damage-billing.ts --print-tsql   (T-SQL for SSMS; no DB connection)
 *
 * Needs explicit sign-off per environment (AGENTS.md → Migrations).
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { DAMAGE_BILLING_DDL } from '../src/server/damageBilling/schema';

const label = (statement: string) => statement.replace(/\s+/g, ' ').trim().slice(0, 90);

async function dryRun() {
  DAMAGE_BILLING_DDL.forEach((s, i) => console.log(`[dry-run] ${String(i + 1).padStart(2)} ${label(s)}`));
  const { getReadPool } = await import('../src/lib/db');
  const { hasDamageBillingSchema } = await import('../src/server/damageBilling/schema');
  const pool = await getReadPool();
  try {
    const ready = await hasDamageBillingSchema(pool);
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
    for (const statement of DAMAGE_BILLING_DDL) {
      await pool.request().query(statement);
      console.log(`✓ ${label(statement)}`);
    }
  } finally {
    await pool.close();
  }
}

async function main() {
  if (process.argv.includes('--print-tsql')) {
    console.log(DAMAGE_BILLING_DDL.map((s) => `${s}\nGO`).join('\n'));
    return;
  }
  await (process.argv.includes('--apply') ? apply() : dryRun());
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
