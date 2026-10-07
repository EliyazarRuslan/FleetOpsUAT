/**
 * Idempotent migration: create the Limousine rate matrix behind Limousine →
 * Rates. Key = Vehicle Type (by name, matching the New Job "Vehicle type"
 * list); one SGD DECIMAL(12,2) column per base charge, NULL = not set.
 * Job charges will reference this matrix later.
 *
 * Also seeds the base cost table (see RATE_CARD):
 * each vehicle type is added to the New Job "Vehicle type" list if missing,
 * and its seeded cells are filled ONLY where still blank — re-running never
 * overwrites a rate edited later in Limousine → Rates.
 *
 * Needs: scripts/add-limousine-options-table.ts (the Vehicle type list).
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-rates-table.ts
 */
import sql from 'mssql';

// Base cost table (SGD). Names match the existing Vehicle type list ("AVF/D9",
// no space — the rate sheet's "AVF/ D9" spelling would create a duplicate type).
// [vehicle type, Transfer Pickup at airport, Transfer Standard, Disposal per hour,
//  Midnight Surcharge, Extra pickup/dropoff location]
const RATE_CARD: [string, number, number, number, number, number][] = [
  ['S-Class', 180, 170, 170, 25, 20],
  ['E-Class', 100, 90, 90, 25, 20],
  ['Sprinter', 190, 180, 180, 30, 30],
  ['AVF/D9', 90, 80, 80, 25, 20],
  ['NVE', 60, 50, 50, 25, 20],
  ['Saloon', 60, 50, 50, 25, 20],
  ['V-Class', 95, 85, 85, 25, 20],
  ['13-Seater', 95, 85, 85, 25, 20],
  ['23-Seater', 130, 120, 120, 30, 30],
  ['44-Seater', 180, 170, 160, 35, 30],
  ['14-ft Lorry', 180, 170, 170, 25, 20],
];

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
    IF OBJECT_ID('dbo.fc_limousine_rates', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.fc_limousine_rates (
        id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_rates PRIMARY KEY DEFAULT NEWID(),
        vehicle_type NVARCHAR(200) NOT NULL CONSTRAINT UQ_fc_limousine_rates_vehicle_type UNIQUE,
        transfer_airport_rate DECIMAL(12, 2) NULL,  -- Transfer Pickup at airport
        transfer_rate DECIMAL(12, 2) NULL,          -- Transfer Standard
        disposal_hourly_rate DECIMAL(12, 2) NULL,   -- Disposal per hour (Min. 3 hrs)
        midnight_surcharge DECIMAL(12, 2) NULL,     -- Midnight Surcharge (2300–0659hrs)
        extra_stop_rate DECIMAL(12, 2) NULL,        -- Extra pickup/dropoff location
        updated_by INT NULL,
        updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_rates_updated_at DEFAULT GETDATE(),
        CONSTRAINT CK_fc_limousine_rates_non_negative CHECK (
          ISNULL(transfer_airport_rate, 0) >= 0 AND ISNULL(transfer_rate, 0) >= 0 AND ISNULL(disposal_hourly_rate, 0) >= 0
          AND ISNULL(midnight_surcharge, 0) >= 0 AND ISNULL(extra_stop_rate, 0) >= 0)
      );
    END
  `);
  console.log('fc_limousine_rates table ready.');

  // Seed — one transaction, so a failure leaves nothing half-applied.
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const [name, airport, standard, hourly, midnight, extra] of RATE_CARD) {
      const result = await new sql.Request(tx)
        .input('name', sql.NVarChar(200), name)
        .input('airport', sql.Decimal(12, 2), airport)
        .input('standard', sql.Decimal(12, 2), standard)
        .input('hourly', sql.Decimal(12, 2), hourly)
        .input('midnight', sql.Decimal(12, 2), midnight)
        .input('extra', sql.Decimal(12, 2), extra)
        .query<{ action: string }>(`
          IF NOT EXISTS (SELECT 1 FROM dbo.fc_limousine_options WHERE kind = 'VEHICLE_TYPE' AND name = @name)
            INSERT INTO dbo.fc_limousine_options (kind, name) VALUES ('VEHICLE_TYPE', @name);

          MERGE dbo.fc_limousine_rates WITH (HOLDLOCK) AS t
          USING (SELECT @name AS vehicle_type) AS s ON t.vehicle_type = s.vehicle_type
          WHEN MATCHED THEN UPDATE SET
            transfer_airport_rate = ISNULL(t.transfer_airport_rate, @airport),
            transfer_rate = ISNULL(t.transfer_rate, @standard),
            disposal_hourly_rate = ISNULL(t.disposal_hourly_rate, @hourly),
            midnight_surcharge = ISNULL(t.midnight_surcharge, @midnight),
            extra_stop_rate = ISNULL(t.extra_stop_rate, @extra)
          WHEN NOT MATCHED THEN INSERT (vehicle_type, transfer_airport_rate, transfer_rate, disposal_hourly_rate, midnight_surcharge, extra_stop_rate)
            VALUES (@name, @airport, @standard, @hourly, @midnight, @extra)
          OUTPUT $action AS action;
        `);
      console.log(`  ${name.padEnd(12)} airport S$${airport} · standard S$${standard} · disposal S$${hourly}/h · midnight S$${midnight} · extra S$${extra} (${result.recordset[0]?.action === 'INSERT' ? 'added' : 'blanks filled'})`);
    }
    await tx.commit();
  } catch (error) {
    await tx.rollback().catch((e) => console.error('rollback failed:', e));
    throw error;
  }
  console.log(`Seeded the base cost table for ${RATE_CARD.length} vehicle types.`);
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
