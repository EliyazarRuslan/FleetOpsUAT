/**
 * Idempotent migration: add obu_number + fuel_type columns to fc_fleet_listing.
 *
 * Source: "CCE fleet Listing.xlsx" → Fleet Listing sheet has two fields with
 * no home in fc_fleet_listing: "OBU Number" and "Fuel Type".
 *
 * Run: DOTENV_CONFIG_PATH=.env.local tsx -r dotenv/config scripts/add-fleet-obu-fuel-columns.ts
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

  for (const [name, type] of [['obu_number', 'NVARCHAR(100)'], ['fuel_type', 'NVARCHAR(100)']] as const) {
    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('fc_fleet_listing') AND name = '${name}'
      )
      BEGIN
        ALTER TABLE fc_fleet_listing ADD ${name} ${type} NULL;
      END
    `);
    console.log(`fc_fleet_listing.${name} ready.`);
  }

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
