/**
 * Idempotent seed: Singapore gazetted public holidays 2024–2026 (MOM list),
 * including the Monday-in-lieu days, into fc_public_holidays. Existing rows are
 * left alone (IF NOT EXISTS on holiday_date).
 *
 * Needed so historical Breakdown Roster payouts price Sun/PH correctly.
 * Run: npx tsx scripts/seed-public-holidays-2024-2026.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool, sql } from '../src/lib/db';

const HOLIDAYS: Array<[string, string]> = [
  ['2024-01-01', "New Year's Day"], ['2024-02-10', 'Chinese New Year'], ['2024-02-11', 'Chinese New Year'], ['2024-02-12', 'Chinese New Year (in lieu)'],
  ['2024-03-29', 'Good Friday'], ['2024-04-10', 'Hari Raya Puasa'], ['2024-05-01', 'Labour Day'], ['2024-05-22', 'Vesak Day'],
  ['2024-06-17', 'Hari Raya Haji'], ['2024-08-09', 'National Day'], ['2024-10-31', 'Deepavali'], ['2024-12-25', 'Christmas Day'],
  ['2025-01-01', "New Year's Day"], ['2025-01-29', 'Chinese New Year'], ['2025-01-30', 'Chinese New Year'], ['2025-03-31', 'Hari Raya Puasa'],
  ['2025-04-18', 'Good Friday'], ['2025-05-01', 'Labour Day'], ['2025-05-12', 'Vesak Day'], ['2025-06-07', 'Hari Raya Haji'],
  ['2025-08-09', 'National Day'], ['2025-10-20', 'Deepavali'], ['2025-12-25', 'Christmas Day'],
  ['2026-01-01', "New Year's Day"], ['2026-02-17', 'Chinese New Year'], ['2026-02-18', 'Chinese New Year'], ['2026-03-21', 'Hari Raya Puasa'],
  ['2026-04-03', 'Good Friday'], ['2026-05-01', 'Labour Day'], ['2026-05-27', 'Hari Raya Haji'], ['2026-05-31', 'Vesak Day'], ['2026-06-01', 'Vesak Day (in lieu)'],
  ['2026-08-09', 'National Day'], ['2026-08-10', 'National Day (in lieu)'], ['2026-11-08', 'Deepavali'], ['2026-11-09', 'Deepavali (in lieu)'], ['2026-12-25', 'Christmas Day'],
];

async function main() {
  const pool = await getPool();
  let inserted = 0;
  for (const [d, n] of HOLIDAYS) {
    const r = await pool.request().input('d', sql.Date, d).input('n', sql.NVarChar(100), n).query(`
      IF NOT EXISTS (SELECT 1 FROM fc_public_holidays WHERE holiday_date = @d)
        INSERT INTO fc_public_holidays (holiday_date, name) VALUES (@d, @n)`);
    inserted += r.rowsAffected[0] ?? 0;
  }
  console.log(`[seed] public holidays 2024–2026 ensured; ${inserted} inserted`);
}
main().then(() => process.exit(0)).catch((e) => { console.error('[seed] failed:', e); process.exit(1); });
