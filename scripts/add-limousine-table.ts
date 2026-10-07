/**
 * Idempotent migration: create the Limousine account table.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-table.ts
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
    IF OBJECT_ID('dbo.Limousine', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.Limousine (
        id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_Limousine PRIMARY KEY DEFAULT NEWID(),
        prefix NVARCHAR(10) NOT NULL,
        first_name NVARCHAR(100) NOT NULL,
        last_name NVARCHAR(100) NOT NULL,
        company_name NVARCHAR(200) NOT NULL,
        address NVARCHAR(500) NOT NULL,
        postal_code NVARCHAR(30) NOT NULL,
        country NVARCHAR(100) NOT NULL,
        office_phone NVARCHAR(30) NOT NULL,
        cellular_phone NVARCHAR(30) NOT NULL,
        account_email NVARCHAR(255) NOT NULL,
        billing_term INT NOT NULL,
        created_by INT NULL,
        created_at DATETIME2 NOT NULL CONSTRAINT DF_Limousine_created_at DEFAULT GETDATE(),
        updated_at DATETIME2 NULL
      );
      CREATE INDEX IX_Limousine_account_email ON dbo.Limousine(account_email);
      CREATE INDEX IX_Limousine_company_name ON dbo.Limousine(company_name);
    END
  `);
  console.log('Limousine table ready.');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
