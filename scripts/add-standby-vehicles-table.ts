/**
 * Idempotent migration: create fc_standby_vehicles.
 *
 * Daily standby scratch list for the Vehicle Availability & Replacement
 * module (mirrors the workbook's "Daily Standby for Breakdown" sheet).
 * Rows are VIEW-ONLY pointers — the vehicle stays in its own register;
 * "Clear" empties the list.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-standby-vehicles-table.ts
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

  await pool.request().query(`
    IF OBJECT_ID('fc_standby_vehicles', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_standby_vehicles (
        id INT IDENTITY(1,1) PRIMARY KEY,
        vehicle_no NVARCHAR(50) NOT NULL,
        source NVARCHAR(40) NULL,          -- pool | CLOSE_RENTAL | AVAILABLE | LOUST | LONG_TERM
        added_by NVARCHAR(255) NULL,
        created_at DATETIME2 DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_fc_standby_vehicles_vehicle UNIQUE (vehicle_no)
      );
    END
  `);
  console.log('fc_standby_vehicles table ready.');

  await pool.request().batch(`
    IF COL_LENGTH('fc_standby_vehicles', 'category') IS NULL
      ALTER TABLE fc_standby_vehicles ADD category NVARCHAR(60) NULL;
  `);
  console.log('category column ready.');

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
