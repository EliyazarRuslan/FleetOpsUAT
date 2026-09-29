/**
 * Idempotent migration: add current_mileage, current_mileage_at and
 * current_mileage_by to fc_detailing_jobs. The CCR/SRT keys in the odometer
 * reading on the mobile Start sheet (every visit); the latest reading is kept
 * on the job and shown in Command Center.
 *
 * MUST run before the code that selects j.current_mileage deploys — the
 * mobile job-card query reads the column.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-detailing-current-mileage.ts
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
    ['current_mileage', 'INT'],
    ['current_mileage_at', 'DATETIME2'],
    ['current_mileage_by', 'NVARCHAR(255)'],
  ] as const) {
    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('fc_detailing_jobs') AND name = '${name}'
      )
      BEGIN
        ALTER TABLE fc_detailing_jobs ADD ${name} ${type} NULL;
      END
    `);
    console.log(`fc_detailing_jobs.${name} ready.`);
  }

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
