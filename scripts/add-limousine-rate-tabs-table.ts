/**
 * Idempotent migration: create the table holding the (renamable) names of the
 * Limousine → Rates tabs, and seed the two tabs with their default names.
 * Existing names are never overwritten on re-run.
 *
 *   VEHICLE → "Vehicle rates"  (the vehicle base-cost matrix)
 *   GENERAL → "General rates"  (general rate charges — table to come)
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-rate-tabs-table.ts
 */
import sql from 'mssql';

const TABS: [key: string, label: string, sortOrder: number][] = [
  ['VEHICLE', 'Vehicle rates', 1],
  ['GENERAL', 'General rates', 2],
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
    IF OBJECT_ID('dbo.fc_limousine_rate_tabs', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.fc_limousine_rate_tabs (
        tab_key NVARCHAR(30) NOT NULL CONSTRAINT PK_fc_limousine_rate_tabs PRIMARY KEY,
        label NVARCHAR(40) NOT NULL,
        sort_order INT NOT NULL CONSTRAINT DF_fc_limousine_rate_tabs_sort DEFAULT 0,
        updated_by INT NULL,
        updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_rate_tabs_updated_at DEFAULT GETDATE()
      );
    END
  `);
  for (const [key, label, sortOrder] of TABS) {
    await pool.request()
      .input('key', sql.NVarChar(30), key)
      .input('label', sql.NVarChar(40), label)
      .input('sort', sql.Int, sortOrder)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.fc_limousine_rate_tabs WHERE tab_key = @key)
          INSERT INTO dbo.fc_limousine_rate_tabs (tab_key, label, sort_order) VALUES (@key, @label, @sort);
      `);
  }
  console.log('fc_limousine_rate_tabs table ready.');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
