/**
 * Idempotent setup for Limousine Credits on Master contracts.
 * - fc_limousine_account_master_rates.credits: the number of Transfer jobs the
 *   contract's account has prepaid (NULL = the contract carries no credits).
 * - fc_limousine_master_credit_claims: one row per Transfer job that claimed a
 *   credit (one claim per job); `refunded` = the job was cancelled and the credit
 *   given back. Removed with its contract (FK cascade) or by
 *   the job DELETE route (no FK to bookings — see add-limousine-job-charges-table.ts).
 *
 * Run only with explicit approval against the configured database:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-master-credits.ts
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
      IF COL_LENGTH('dbo.fc_limousine_account_master_rates', 'credits') IS NULL
      BEGIN
        ALTER TABLE dbo.fc_limousine_account_master_rates ADD credits INT NULL
          CONSTRAINT CK_fc_limousine_account_master_rates_credits CHECK (credits IS NULL OR credits >= 0);
      END
    `);
    await pool.request().query(`
      IF OBJECT_ID('dbo.fc_limousine_master_credit_claims', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_master_credit_claims (
          id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_master_credit_claims PRIMARY KEY DEFAULT NEWID(),
          period_id UNIQUEIDENTIFIER NOT NULL,
          booking_id UNIQUEIDENTIFIER NOT NULL,
          claimed_by INT NULL,
          claimed_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_master_credit_claims_claimed_at DEFAULT GETDATE(),
          -- A cancelled job whose credit went back to the contract.
          refunded BIT NOT NULL CONSTRAINT DF_fc_limousine_master_credit_claims_refunded DEFAULT 0,
          CONSTRAINT UQ_fc_limousine_master_credit_claims_booking UNIQUE (booking_id),
          CONSTRAINT FK_fc_limousine_master_credit_claims_period FOREIGN KEY (period_id)
            REFERENCES dbo.fc_limousine_account_master_rates(id) ON DELETE CASCADE
        );
        CREATE INDEX IX_fc_limousine_master_credit_claims_period
          ON dbo.fc_limousine_master_credit_claims (period_id, claimed_at);
      END
    `);
    await pool.request().query(`
      IF COL_LENGTH('dbo.fc_limousine_master_credit_claims', 'refunded') IS NULL
        ALTER TABLE dbo.fc_limousine_master_credit_claims ADD refunded BIT NOT NULL
          CONSTRAINT DF_fc_limousine_master_credit_claims_refunded DEFAULT 0;
    `);
    console.log('Limousine Credits ready.');
  } finally {
    await pool.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
