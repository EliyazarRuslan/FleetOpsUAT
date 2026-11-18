/**
 * Idempotent: adds Minimum Disposal Hours (whole hours, INT NULL) to the Normal
 * and Peak Period rate matrices — General Rates and Account Master Rates.
 * Blank (NULL) = not set. Pricing does not read it yet.
 *
 * Run only with explicit approval against the configured database:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-min-disposal-hours-column.ts
 */
import sql from 'mssql';

// Table names come from this constant only.
const TABLES = [
  'fc_limousine_rates',
  'fc_limousine_peak_rates',
  'fc_limousine_account_master_vehicle_rates',
  'fc_limousine_account_master_peak_rates',
] as const;

function parseUrl(url: string): sql.config {
  const match = url.match(/^sqlserver:\/\/([^:]+):([^@]+)@([^:]+):(\d+);(.+)$/);
  if (!match) throw new Error('Bad DATABASE_URL');
  const [, user, password, server, port, paramsText] = match;
  const params = Object.fromEntries(paramsText.split(';').filter(Boolean).map((entry) => {
    const index = entry.indexOf('=');
    return [entry.slice(0, index).trim(), entry.slice(index + 1).trim()];
  }));
  return {
    server,
    port: Number(port),
    database: params.database,
    user,
    password,
    options: { encrypt: params.encrypt !== 'false', trustServerCertificate: params.trustServerCertificate === 'true' },
    requestTimeout: 120_000,
  } satisfies sql.config;
}

async function run() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const pool = await sql.connect(parseUrl(databaseUrl));
  try {
    for (const table of TABLES) {
      // ADD and the CHECK run as separate batches: the new column must exist
      // before a constraint can reference it.
      await pool.request().query(`
        IF OBJECT_ID('dbo.${table}', 'U') IS NOT NULL AND COL_LENGTH('dbo.${table}', 'min_disposal_hours') IS NULL
          ALTER TABLE dbo.${table} ADD min_disposal_hours INT NULL;
      `);
      await pool.request().query(`
        IF OBJECT_ID('dbo.${table}', 'U') IS NOT NULL
          AND OBJECT_ID('dbo.CK_${table}_min_disposal_hours', 'C') IS NULL
          ALTER TABLE dbo.${table} ADD CONSTRAINT CK_${table}_min_disposal_hours
            CHECK (min_disposal_hours IS NULL OR min_disposal_hours BETWEEN 1 AND 999);
      `);
      const exists = await pool.request().query<{ ok: number }>(
        `SELECT CASE WHEN COL_LENGTH('dbo.${table}', 'min_disposal_hours') IS NULL THEN 0 ELSE 1 END AS ok`,
      );
      console.log(`${table}: ${exists.recordset[0]?.ok ? 'min_disposal_hours ready' : 'table missing — skipped'}`);
    }
  } finally {
    await pool.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
