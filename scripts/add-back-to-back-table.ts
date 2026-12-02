/**
 * Idempotent migration for Back-To-Back (context 2026-12-02 §Data): the
 * fc_back_to_back ledger table, its CHECKs, its four indexes and the unique
 * (CCR, client_request_id) index that makes the confirm idempotent. Every
 * statement is guarded, so re-runs are safe. The table's presence switches
 * the feature on (hasBackToBackTable) — run it only on sign-off, UAT first.
 *
 * Run:   npx tsx scripts/add-back-to-back-table.ts
 * PROD:  npx tsx scripts/add-back-to-back-table.ts --print-tsql   (prints T-SQL for SSMS; no DB connection)
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { BACK_TO_BACK_DDL } from '../src/server/backToBack/schema';

const label = (statement: string) => statement.replace(/\s+/g, ' ').trim().slice(0, 60);

async function main() {
  if (process.argv.includes('--print-tsql')) {
    console.log(
      ['-- Run in SSMS with SQLCMD mode ON (Query > SQLCMD Mode)', ':on error exit', ...BACK_TO_BACK_DDL.map((s) => `${s}\nGO`)].join('\n'),
    );
    return;
  }
  const { getPool } = await import('../src/lib/db');
  const pool = await getPool();
  try {
    for (const statement of BACK_TO_BACK_DDL) {
      await pool.request().query(statement);
      console.log(`✓ ${label(statement)}`);
    }
  } finally {
    await pool.close();
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
