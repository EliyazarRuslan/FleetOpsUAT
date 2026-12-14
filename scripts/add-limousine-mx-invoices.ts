/**
 * Idempotent migration for the Limousine / Chauffeur → Maximo invoice:
 * creates fc_limousine_account_mx_customers and fc_limousine_mx_invoices with
 * their indexes. Every statement is guarded, so re-runs are safe; nothing
 * existing is altered, updated or dropped. There is no seed step.
 *
 * Dry run (default): lists the statements and reads whether the schema is
 *                    already present (read pool) — changes nothing.
 * Apply:             npx tsx scripts/add-limousine-mx-invoices.ts --apply
 * SSMS:              npx tsx scripts/add-limousine-mx-invoices.ts --print-tsql   (T-SQL only; no DB connection)
 *
 * Needs explicit sign-off per environment (AGENTS.md → Migrations).
 */
import { LIMO_INVOICE_DDL, limoInvoiceTsql } from '../src/server/limoInvoice/schema';

const label = (statement: string) => statement.replace(/\s+/g, ' ').trim().slice(0, 90);

async function dryRun() {
  LIMO_INVOICE_DDL.forEach((s, i) => console.log(`[dry-run] ${String(i + 1).padStart(2)} ${label(s)}`));
  const { getReadPool } = await import('../src/lib/db');
  const { hasLimoInvoiceSchema } = await import('../src/server/limoInvoice/schema');
  const pool = await getReadPool();
  try {
    const ready = await hasLimoInvoiceSchema(pool);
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
    for (const statement of LIMO_INVOICE_DDL) {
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
    console.log(limoInvoiceTsql());
    return;
  }
  const dotenv = (await import('dotenv')).default;
  dotenv.config({ path: '.env.local' });
  dotenv.config({ path: '.env' });
  await (process.argv.includes('--apply') ? apply() : dryRun());
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
