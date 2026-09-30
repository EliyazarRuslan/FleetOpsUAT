/**
 * One-off backfill: split the pre-2026-09-30 merged rental lane.
 *
 * Every rental job sat in time_slot = 'RETURNS', with Open vs Close derived
 * from the replacement plate. The planner now has three user-chosen lanes
 * (OPEN_RENTAL, CLOSE_RENTAL, SAFEKEEPING — see src/lib/rentalState.ts):
 *
 *   RETURNS + replacement plate   -> CLOSE_RENTAL
 *   RETURNS + no replacement      -> OPEN_RENTAL
 *
 * All statuses (history included) so Job Completed / dashboard exclusions stay
 * consistent. Idempotent — a second run finds no RETURNS rows.
 * Run AFTER the code that knows the new lanes is deployed (the new code still
 * reads RETURNS correctly, the old code does not read the new lanes).
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/backfill-rental-lanes.ts
 */
import sql from 'mssql';

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/);
  if (!m) throw new Error('Bad DATABASE_URL');
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(
    paramStr.split(';').filter(Boolean).map((kv) => {
      const i = kv.indexOf('=');
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  return {
    server, port: Number(portStr), database: params.database,
    user: params.user, password: params.password,
    options: {
      encrypt: params.encrypt !== 'false',
      trustServerCertificate: params.trustServerCertificate === 'true',
      enableArithAbort: true,
    },
    requestTimeout: 120_000,
  } satisfies sql.config;
}

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  const before = await pool.request().query(`
    SELECT
      SUM(CASE WHEN LTRIM(RTRIM(ISNULL(replacement_vehicle, ''))) = '' THEN 1 ELSE 0 END) AS open_rows,
      SUM(CASE WHEN LTRIM(RTRIM(ISNULL(replacement_vehicle, ''))) <> '' THEN 1 ELSE 0 END) AS close_rows
    FROM fc_detailing_jobs WHERE time_slot = 'RETURNS'
  `);
  console.log('RETURNS rows before:', before.recordset[0]);

  const close = await pool.request().query(`
    UPDATE fc_detailing_jobs SET time_slot = 'CLOSE_RENTAL'
    WHERE time_slot = 'RETURNS' AND LTRIM(RTRIM(ISNULL(replacement_vehicle, ''))) <> ''
  `);
  const open = await pool.request().query(`
    UPDATE fc_detailing_jobs SET time_slot = 'OPEN_RENTAL'
    WHERE time_slot = 'RETURNS'
  `);
  console.log(`Moved ${close.rowsAffected[0]} to CLOSE_RENTAL, ${open.rowsAffected[0]} to OPEN_RENTAL.`);

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
