/**
 * Idempotent migration: the Limousine Peak Event rate matrix behind Rates →
 * Peak Event rates — the same shape as dbo.fc_limousine_rates (one row per
 * Vehicle Type, by name; one SGD DECIMAL(12,2) column per base charge, NULL =
 * not set). A job marked Peak Event Period is priced from this matrix, with a
 * 4-hour Disposal minimum. Starts empty — the rates are entered in the app.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-peak-rates-table.ts
 */
import sql from 'mssql';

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
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));
  await pool.request().query(`
    IF OBJECT_ID('dbo.fc_limousine_peak_rates', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.fc_limousine_peak_rates (
        id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_peak_rates PRIMARY KEY DEFAULT NEWID(),
        vehicle_type NVARCHAR(200) NOT NULL CONSTRAINT UQ_fc_limousine_peak_rates_vehicle_type UNIQUE,
        transfer_airport_rate DECIMAL(12, 2) NULL,  -- Transfer Pickup at airport
        transfer_rate DECIMAL(12, 2) NULL,          -- Transfer Standard
        disposal_hourly_rate DECIMAL(12, 2) NULL,   -- Disposal per hour (Min. 4 hrs in a Peak Event Period)
        midnight_surcharge DECIMAL(12, 2) NULL,     -- Midnight Surcharge (2300–0659hrs)
        extra_stop_rate DECIMAL(12, 2) NULL,        -- Extra pickup/dropoff location
        updated_by INT NULL,
        updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_peak_rates_updated_at DEFAULT GETDATE(),
        CONSTRAINT CK_fc_limousine_peak_rates_non_negative CHECK (
          ISNULL(transfer_airport_rate, 0) >= 0 AND ISNULL(transfer_rate, 0) >= 0 AND ISNULL(disposal_hourly_rate, 0) >= 0
          AND ISNULL(midnight_surcharge, 0) >= 0 AND ISNULL(extra_stop_rate, 0) >= 0)
      );
    END
  `);
  console.log('fc_limousine_peak_rates table ready (empty — enter the rates in Limousine → Rates → Peak Event rates).');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
