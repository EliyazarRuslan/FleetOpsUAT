/**
 * Idempotent setup for the Limousine Rate Log (Rates → Rate Log): one row per
 * changed General Rates / Subcon Rates cell, with its item path
 * ("General Rates - Normal Period - 44-Seater - Transfer Standard"), the value
 * before and after, who changed it and when (UTC). Rows of one save share batch_id.
 *
 * Run only with explicit approval against the configured database:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-rate-change-log-table.ts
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
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const pool = await sql.connect(parseUrl(databaseUrl));
  try {
    await pool.request().query(`
      IF OBJECT_ID('dbo.fc_limousine_rate_change_log', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_rate_change_log (
          id BIGINT IDENTITY(1, 1) NOT NULL CONSTRAINT PK_fc_limousine_rate_change_log PRIMARY KEY,
          batch_id UNIQUEIDENTIFIER NOT NULL,
          source VARCHAR(20) NOT NULL,
          item_path NVARCHAR(400) NOT NULL,
          old_value NVARCHAR(500) NULL,
          new_value NVARCHAR(500) NULL,
          changed_by INT NULL,
          changed_by_name NVARCHAR(200) NULL,
          changed_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_rate_change_log_changed_at DEFAULT SYSUTCDATETIME(),
          CONSTRAINT CK_fc_limousine_rate_change_log_source CHECK (source IN ('GENERAL', 'SUBCON'))
        );
        CREATE INDEX IX_fc_limousine_rate_change_log_changed_at
          ON dbo.fc_limousine_rate_change_log (changed_at DESC, id DESC);
      END
    `);
    console.log('fc_limousine_rate_change_log table ready.');
  } finally {
    await pool.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
