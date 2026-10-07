/**
 * Idempotent migration: the Limousine "Additional charges" table (Rates →
 * General rates → Additional charges) — Item · Charge (SGD DECIMAL(12,2)) ·
 * Description, rows added / edited / removed by users. A row with a `code` is
 * read by the pricing (it can be edited but not deleted); user rows have none.
 *
 * Seeds (each only if its code is missing — never overwrites an edited row):
 *   BOOSTER_SEAT                 S$10   per booster seat
 *   BABY_SEAT                    S$20   per baby seat
 *   OUTSIDE_CITY_LARGE           S$25   outside city area, 23-Seater / 44-Seater
 *   OUTSIDE_CITY_STANDARD        S$15   outside city area, any other vehicle
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-additional-charges-table.ts
 */
import sql from 'mssql';

const OUTSIDE_CITY_AREAS = 'Woodlands, Jurong Island, Shipyards, Tuas, Airbase and Naval Base';
const SEED: [code: string, item: string, charge: number, description: string][] = [
  // Shown on Rates → Chauffeur (CHAUFFEUR_… codes); not applied while
  // Chauffeur-Only Service is withdrawn.
  ['CHAUFFEUR_ENTERING_MALAYSIA', 'Chauffeur Entering Malaysia', 100, 'Entry into Malaysia'],
  // Additional items on a job (charged per seat / once per job).
  ['BOOSTER_SEAT', 'Booster seat (per seat)', 10, ''],
  ['BABY_SEAT', 'Baby seat (per seat)', 20, ''],
  ['OUTSIDE_CITY_LARGE', 'Pick-up or drop-off outside city area — 23-Seater and 44-Seater', 25, OUTSIDE_CITY_AREAS],
  ['OUTSIDE_CITY_STANDARD', 'Pick-up or drop-off outside city area — others', 15, OUTSIDE_CITY_AREAS],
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
    IF OBJECT_ID('dbo.fc_limousine_additional_charges', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.fc_limousine_additional_charges (
        id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_additional_charges PRIMARY KEY DEFAULT NEWID(),
        code NVARCHAR(60) NULL,
        item NVARCHAR(100) NOT NULL,
        charge DECIMAL(12, 2) NOT NULL CONSTRAINT CK_fc_limousine_additional_charges_charge CHECK (charge >= 0),
        description NVARCHAR(500) NULL,
        sort_order INT NOT NULL CONSTRAINT DF_fc_limousine_additional_charges_sort DEFAULT 0,
        updated_by INT NULL,
        updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_additional_charges_updated_at DEFAULT GETDATE()
      );
      CREATE UNIQUE INDEX UX_fc_limousine_additional_charges_code ON dbo.fc_limousine_additional_charges (code) WHERE code IS NOT NULL;
    END
  `);
  for (const [i, [code, item, charge, description]] of SEED.entries()) {
    await pool.request()
      .input('code', sql.NVarChar(60), code)
      .input('item', sql.NVarChar(100), item)
      .input('charge', sql.Decimal(12, 2), charge)
      .input('description', sql.NVarChar(500), description || null)
      .input('sort', sql.Int, i + 1)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.fc_limousine_additional_charges WHERE code = @code)
          INSERT INTO dbo.fc_limousine_additional_charges (code, item, charge, description, sort_order) VALUES (@code, @item, @charge, @description, @sort);
      `);
    console.log(`  ${item} — S$${charge} — ${description}`);
  }
  console.log('fc_limousine_additional_charges table ready.');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
