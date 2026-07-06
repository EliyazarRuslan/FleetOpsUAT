/**
 * One-off migration: add intake channel (CALL / SMS / EMAIL / WHATSAPP) to
 * fc_call_intakes so multi-channel intake per Phase-1 scope B can be recorded.
 * Idempotent.
 *
 * Run: npx tsx scripts/migrate-call-intake-channel.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  const exists = await pool
    .request()
    .query(
      `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fc_call_intakes' AND COLUMN_NAME = 'channel'`,
    );
  if (exists.recordset.length === 0) {
    await pool.request().query(`ALTER TABLE fc_call_intakes ADD channel NVARCHAR(20) NULL`);
    console.log('✓ added fc_call_intakes.channel');
  } else {
    console.log('• fc_call_intakes.channel already exists — skip');
  }
  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
