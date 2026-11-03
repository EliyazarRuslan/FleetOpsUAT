/**
 * Idempotent migration for the Vendor Portal (spec 2026-10-19 §5): fc_vendor_users,
 * vendor links + revision columns on workshop_jobs / quotations / quotation_items,
 * and quotation_revisions. Every statement is guarded, so re-runs are safe.
 *
 * Run:   npx tsx scripts/add-vendor-portal.ts
 * PROD:  npx tsx scripts/add-vendor-portal.ts --print-tsql   (prints T-SQL for SSMS; no DB connection)
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { VENDOR_PORTAL_DDL } from '../src/server/vendorPortal/schema';

const label = (statement: string) => statement.replace(/\s+/g, ' ').trim().slice(0, 60);

async function main() {
  if (process.argv.includes('--print-tsql')) {
    console.log(VENDOR_PORTAL_DDL.map((s) => `${s}\nGO`).join('\n'));
    return;
  }
  const { getPool } = await import('../src/lib/db');
  const pool = await getPool();
  try {
    for (const statement of VENDOR_PORTAL_DDL) {
      await pool.request().query(statement);
      console.log(`✓ ${label(statement)}`);
    }
  } finally {
    await pool.close();
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
