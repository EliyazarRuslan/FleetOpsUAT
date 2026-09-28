/**
 * Idempotent migration: add vep_number, replacement_vep_number and
 * replacement_fuel_type to detailing_reports (mobile detailing form — VEP is
 * CCR-typed; the replacement's fuel type is snapshotted from the fleet master).
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-report-vep-columns.ts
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

  for (const [name, type] of [
    ['vep_number', 'NVARCHAR(50)'],
    ['replacement_vep_number', 'NVARCHAR(50)'],
    ['replacement_fuel_type', 'NVARCHAR(50)'],
  ] as const) {
    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('detailing_reports') AND name = '${name}'
      )
      BEGIN
        ALTER TABLE detailing_reports ADD ${name} ${type} NULL;
      END
    `);
    console.log(`detailing_reports.${name} ready.`);
  }

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
