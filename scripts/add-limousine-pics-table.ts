/**
 * Idempotent migration: add additional persons in charge to Limousine accounts.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-pics-table.ts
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
    IF OBJECT_ID('dbo.LimousinePIC', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.LimousinePIC (
        id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_LimousinePIC PRIMARY KEY DEFAULT NEWID(),
        account_id UNIQUEIDENTIFIER NOT NULL,
        prefix NVARCHAR(10) NOT NULL,
        first_name NVARCHAR(100) NOT NULL,
        last_name NVARCHAR(100) NOT NULL,
        personal_email NVARCHAR(255) NULL,
        personal_phone NVARCHAR(30) NULL,
        display_order INT NOT NULL,
        created_at DATETIME2 NOT NULL CONSTRAINT DF_LimousinePIC_created_at DEFAULT GETDATE(),
        CONSTRAINT FK_LimousinePIC_Limousine FOREIGN KEY (account_id)
          REFERENCES dbo.Limousine(id) ON DELETE CASCADE
      );
    END

    IF COL_LENGTH('dbo.LimousinePIC', 'personal_email') IS NULL
      ALTER TABLE dbo.LimousinePIC ADD personal_email NVARCHAR(255) NULL;
    IF COL_LENGTH('dbo.LimousinePIC', 'personal_phone') IS NULL
      ALTER TABLE dbo.LimousinePIC ADD personal_phone NVARCHAR(30) NULL;

    IF NOT EXISTS (
      SELECT 1 FROM sys.indexes
      WHERE name = 'IX_LimousinePIC_account_order'
        AND object_id = OBJECT_ID('dbo.LimousinePIC')
    )
    BEGIN
      CREATE INDEX IX_LimousinePIC_account_order
        ON dbo.LimousinePIC(account_id, display_order);
    END
  `);
  console.log('Limousine PIC table ready.');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
