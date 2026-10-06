/**
 * Idempotent migration: detailing_reports.detail_reason — the CCR's
 * explanation when No. of Detail is above 1 (mobile form requires it; the
 * approver reads it on the claim card, the day receipt and the statement).
 *
 * Run: npx tsx scripts/add-detail-reason.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  await pool.request().query(`
    IF COL_LENGTH('detailing_reports', 'detail_reason') IS NULL
      ALTER TABLE detailing_reports ADD detail_reason NVARCHAR(500) NULL;
  `);
  console.log('[migrate] detailing_reports.detail_reason ensured');
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
