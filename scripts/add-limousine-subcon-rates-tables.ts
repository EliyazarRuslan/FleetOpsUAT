/**
 * Idempotent setup for Limousine Subcon Rates (Rates → Subcon Rates).
 * One rate sheet per subcon: Normal / Peak Period matrices, Malaysia Disposal
 * (fc_limousine_subcon_general_rates, MY_* keys) and Additional charges.
 * Money is DECIMAL(12,2) SGD. Seeds Top Limo, Redline Coaches and Luxury Limo.
 *
 * Run only with explicit approval against the configured database:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-subcon-rates-tables.ts
 */
import sql from 'mssql';

const SEED_SUBCONS = ['Top Limo', 'Redline Coaches', 'Luxury Limo'] as const;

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

/** Normal and Peak Period matrices share one shape: Vehicle Type × Arrival
 *  (transfer_airport_rate), Departure, Transfer, Disposal, Minimum Disposal Hours,
 *  Midnight Surcharge, Stopover charge (extra_stop_rate), Outside City surcharge.
 *  Table names are constants. */
function vehicleRatesTable(table: 'fc_limousine_subcon_vehicle_rates' | 'fc_limousine_subcon_peak_rates') {
  return `
    IF OBJECT_ID('dbo.${table}', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.${table} (
        subcon_id UNIQUEIDENTIFIER NOT NULL,
        vehicle_type NVARCHAR(200) NOT NULL,
        transfer_airport_rate DECIMAL(12, 2) NULL,
        departure_rate DECIMAL(12, 2) NULL CONSTRAINT CK_${table}_departure_rate CHECK (departure_rate IS NULL OR departure_rate >= 0),
        transfer_rate DECIMAL(12, 2) NULL,
        disposal_hourly_rate DECIMAL(12, 2) NULL,
        min_disposal_hours INT NULL,
        midnight_surcharge DECIMAL(12, 2) NULL,
        extra_stop_rate DECIMAL(12, 2) NULL,
        outside_city_surcharge DECIMAL(12, 2) NULL CONSTRAINT CK_${table}_outside_city_surcharge CHECK (outside_city_surcharge IS NULL OR outside_city_surcharge >= 0),
        CONSTRAINT PK_${table} PRIMARY KEY (subcon_id, vehicle_type),
        CONSTRAINT FK_${table}_subcon FOREIGN KEY (subcon_id)
          REFERENCES dbo.fc_limousine_subcons(id) ON DELETE CASCADE,
        CONSTRAINT CK_${table}_non_negative CHECK (
          ISNULL(transfer_airport_rate, 0) >= 0 AND ISNULL(transfer_rate, 0) >= 0
          AND ISNULL(disposal_hourly_rate, 0) >= 0 AND ISNULL(midnight_surcharge, 0) >= 0
          AND ISNULL(extra_stop_rate, 0) >= 0),
        CONSTRAINT CK_${table}_min_disposal_hours CHECK (min_disposal_hours IS NULL OR min_disposal_hours BETWEEN 1 AND 999)
      );
    END
  `;
}

/** Tables created before Departure / Outside City surcharge existed get the two columns. */
function addNewRateColumns(table: 'fc_limousine_subcon_vehicle_rates' | 'fc_limousine_subcon_peak_rates') {
  return (['departure_rate', 'outside_city_surcharge'] as const).map((column) => `
    IF COL_LENGTH('dbo.${table}', '${column}') IS NULL
      ALTER TABLE dbo.${table} ADD ${column} DECIMAL(12, 2) NULL
        CONSTRAINT CK_${table}_${column} CHECK (${column} IS NULL OR ${column} >= 0);
  `).join('\n');
}

async function run() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const pool = await sql.connect(parseUrl(databaseUrl));
  try {
    await pool.request().query(`
      IF OBJECT_ID('dbo.fc_limousine_subcons', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_subcons (
          id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_subcons PRIMARY KEY DEFAULT NEWID(),
          name NVARCHAR(200) NOT NULL CONSTRAINT UQ_fc_limousine_subcons_name UNIQUE,
          created_by INT NULL,
          created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_subcons_created_at DEFAULT GETDATE(),
          updated_by INT NULL,
          updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_subcons_updated_at DEFAULT GETDATE()
        );
      END
    `);
    await pool.request().query(vehicleRatesTable('fc_limousine_subcon_vehicle_rates'));
    await pool.request().query(vehicleRatesTable('fc_limousine_subcon_peak_rates'));
    await pool.request().query(addNewRateColumns('fc_limousine_subcon_vehicle_rates'));
    await pool.request().query(addNewRateColumns('fc_limousine_subcon_peak_rates'));
    await pool.request().query(`
      IF OBJECT_ID('dbo.fc_limousine_subcon_general_rates', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_subcon_general_rates (
          subcon_id UNIQUEIDENTIFIER NOT NULL,
          rate_key NVARCHAR(40) NOT NULL,
          amount DECIMAL(12, 2) NULL,
          CONSTRAINT PK_fc_limousine_subcon_general_rates PRIMARY KEY (subcon_id, rate_key),
          CONSTRAINT FK_fc_limousine_subcon_general_rates_subcon FOREIGN KEY (subcon_id)
            REFERENCES dbo.fc_limousine_subcons(id) ON DELETE CASCADE,
          CONSTRAINT CK_fc_limousine_subcon_general_rates_non_negative CHECK (amount IS NULL OR amount >= 0)
        );
      END

      IF OBJECT_ID('dbo.fc_limousine_subcon_additional_charges', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_subcon_additional_charges (
          subcon_id UNIQUEIDENTIFIER NOT NULL,
          charge_code NVARCHAR(80) NOT NULL,
          charge DECIMAL(12, 2) NOT NULL,
          description NVARCHAR(500) NULL,
          CONSTRAINT PK_fc_limousine_subcon_additional_charges PRIMARY KEY (subcon_id, charge_code),
          CONSTRAINT FK_fc_limousine_subcon_additional_charges_subcon FOREIGN KEY (subcon_id)
            REFERENCES dbo.fc_limousine_subcons(id) ON DELETE CASCADE,
          CONSTRAINT CK_fc_limousine_subcon_additional_charges_non_negative CHECK (charge >= 0)
        );
      END
    `);
    for (const name of SEED_SUBCONS) {
      await pool.request().input('name', sql.NVarChar(200), name).query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.fc_limousine_subcons WHERE LOWER(name) = LOWER(@name))
          INSERT INTO dbo.fc_limousine_subcons (name) VALUES (@name);
      `);
    }
    const count = await pool.request().query<{ total: number }>('SELECT COUNT(*) AS total FROM dbo.fc_limousine_subcons');
    console.log(`fc_limousine_subcon_* tables ready (${count.recordset[0]?.total ?? 0} subcons).`);
  } finally {
    await pool.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
