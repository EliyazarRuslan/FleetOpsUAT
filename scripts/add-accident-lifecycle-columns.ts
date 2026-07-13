/**
 * Idempotent migration: extend the EXISTING fc_accident_cases table with the
 * Accident module's lifecycle stamps + a section index.
 *
 * The table itself already exists (Fleet Accidents tab / Workshop sync /
 * Repair Completed module). The new columns record when the automation moved
 * a case: repair done → pending billing → billed (Repair Done register) →
 * MX closed.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-accident-lifecycle-columns.ts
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
    IF COL_LENGTH('fc_accident_cases', 'repair_done_at') IS NULL
      ALTER TABLE fc_accident_cases ADD repair_done_at DATETIME2 NULL;
    IF COL_LENGTH('fc_accident_cases', 'billed_at') IS NULL
      ALTER TABLE fc_accident_cases ADD billed_at DATETIME2 NULL;
    IF COL_LENGTH('fc_accident_cases', 'mx_closed_at') IS NULL
      ALTER TABLE fc_accident_cases ADD mx_closed_at DATETIME2 NULL;
  `);
  console.log('lifecycle columns ready.');

  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.indexes
      WHERE name = 'IX_fc_accident_cases_section' AND object_id = OBJECT_ID('fc_accident_cases')
    )
    BEGIN
      CREATE INDEX IX_fc_accident_cases_section ON fc_accident_cases (section);
    END
  `);
  console.log('IX_fc_accident_cases_section ready.');

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
