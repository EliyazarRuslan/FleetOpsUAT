/**
 * Singapore public holidays 2027 (MOM gazette) → fc_public_holidays, the
 * company-wide list (Admin → Public Holidays). Idempotent: a date already on
 * the list is skipped, never overwritten.
 *
 * Dry run (lists what would be added, writes nothing):
 *   $env:DOTENV_CONFIG_PATH='.env.local'; npx tsx -r dotenv/config scripts/add-public-holidays-2027.ts
 * Apply:
 *   $env:DOTENV_CONFIG_PATH='.env.local'; npx tsx -r dotenv/config scripts/add-public-holidays-2027.ts --apply
 */
import { getPool, sql } from '../src/lib/db';

const APPLY = process.argv.includes('--apply');

const HOLIDAYS_2027: [date: string, name: string][] = [
  ['2027-01-01', "New Year's Day"],
  ['2027-02-06', 'Chinese New Year'],
  ['2027-02-07', 'Chinese New Year'],
  ['2027-02-08', 'Chinese New Year (In lieu)'],
  ['2027-03-10', 'Hari Raya Puasa'],
  ['2027-03-26', 'Good Friday'],
  ['2027-05-01', 'Labour Day'],
  ['2027-05-17', 'Hari Raya Haji'],
  ['2027-05-20', 'Vesak Day'],
  ['2027-08-09', 'National Day'],
  ['2027-10-28', 'Deepavali'],
  ['2027-12-25', 'Christmas Day'],
];

async function run() {
  const pool = await getPool();
  const existing = await pool.request().query<{ date: string; name: string }>(
    "SELECT CONVERT(varchar(10), holiday_date, 23) AS date, name FROM fc_public_holidays WHERE holiday_date >= '2027-01-01' AND holiday_date < '2028-01-01' ORDER BY holiday_date",
  );
  const have = new Map(existing.recordset.map((r) => [r.date, r.name]));
  console.log(`Already on the list for 2027: ${existing.recordset.length}`);
  for (const r of existing.recordset) console.log(`  ${r.date}  ${r.name}`);

  const toAdd = HOLIDAYS_2027.filter(([date]) => !have.has(date));
  for (const [date, name] of HOLIDAYS_2027) {
    console.log(`  ${have.has(date) ? 'skip' : 'add '}  ${date}  ${name}${have.has(date) ? `  (already: ${have.get(date)})` : ''}`);
  }
  if (!APPLY) {
    console.log(`Dry run: ${toAdd.length} holiday(s) would be added. Re-run with --apply to write them.`);
    return;
  }
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const [date, name] of toAdd) {
      await new sql.Request(tx).input('date', sql.VarChar(10), date).input('name', sql.NVarChar(100), name).query(`
        IF NOT EXISTS (SELECT 1 FROM fc_public_holidays WHERE holiday_date = CONVERT(date, @date, 23))
          INSERT INTO fc_public_holidays (holiday_date, name) VALUES (CONVERT(date, @date, 23), @name);
      `);
    }
    await tx.commit();
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
  console.log(`Applied: ${toAdd.length} holiday(s) added for 2027.`);
}

run().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
