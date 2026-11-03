/**
 * Idempotent migration: add the excess columns to fc_accident_cases.
 *
 * POST /api/fleet/accidents used to run this ALTER on every request. Schema
 * changes belong in a reviewed script, so it lives here now. Most databases
 * already have both columns (the old request-time ALTER added them), so this
 * is usually a no-op; run it once per environment before deploying.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-accident-excess-columns.ts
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

  await pool.request().batch(`
    IF COL_LENGTH('fc_accident_cases', 'malaysia_excess') IS NULL
      ALTER TABLE fc_accident_cases ADD malaysia_excess DECIMAL(12, 2) NULL;
    IF COL_LENGTH('fc_accident_cases', 'windscreen_excess') IS NULL
      ALTER TABLE fc_accident_cases ADD windscreen_excess DECIMAL(12, 2) NULL;
  `);
  console.log('excess columns ready.');

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
