/**
 * Idempotent setup for account-specific Limousine rate periods.
 * Account periods and their vehicle, general, and additional rates use typed
 * DECIMAL(12,2) SGD columns.
 *
 * Run only with explicit approval against the configured database:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-account-master-rates-table.ts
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
      IF OBJECT_ID('dbo.fc_limousine_account_master_rates', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_account_master_rates (
          id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_account_master_rates PRIMARY KEY DEFAULT NEWID(),
          account_id UNIQUEIDENTIFIER NOT NULL,
          effective_from DATE NOT NULL,
          effective_to DATE NULL,
          updated_by INT NULL,
          updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_account_master_rates_updated_at DEFAULT GETDATE(),
          CONSTRAINT CK_fc_limousine_account_master_rates_dates CHECK (effective_to IS NULL OR effective_to >= effective_from)
        );
        CREATE INDEX IX_fc_limousine_account_master_rates_account_dates
          ON dbo.fc_limousine_account_master_rates (account_id, effective_from, effective_to);
      END

      IF OBJECT_ID('dbo.fc_limousine_account_master_vehicle_rates', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_account_master_vehicle_rates (
          period_id UNIQUEIDENTIFIER NOT NULL,
          vehicle_type NVARCHAR(200) NOT NULL,
          transfer_airport_rate DECIMAL(12, 2) NULL,
          transfer_rate DECIMAL(12, 2) NULL,
          disposal_hourly_rate DECIMAL(12, 2) NULL,
          midnight_surcharge DECIMAL(12, 2) NULL,
          extra_stop_rate DECIMAL(12, 2) NULL,
          CONSTRAINT PK_fc_limousine_account_master_vehicle_rates PRIMARY KEY (period_id, vehicle_type),
          CONSTRAINT FK_fc_limousine_account_master_vehicle_rates_period FOREIGN KEY (period_id)
            REFERENCES dbo.fc_limousine_account_master_rates(id) ON DELETE CASCADE,
          CONSTRAINT CK_fc_limousine_account_master_vehicle_rates_non_negative CHECK (
            ISNULL(transfer_airport_rate, 0) >= 0 AND ISNULL(transfer_rate, 0) >= 0
            AND ISNULL(disposal_hourly_rate, 0) >= 0 AND ISNULL(midnight_surcharge, 0) >= 0
            AND ISNULL(extra_stop_rate, 0) >= 0)
        );
      END

      IF OBJECT_ID('dbo.fc_limousine_account_master_peak_rates', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_account_master_peak_rates (
          period_id UNIQUEIDENTIFIER NOT NULL,
          vehicle_type NVARCHAR(200) NOT NULL,
          transfer_airport_rate DECIMAL(12, 2) NULL,
          transfer_rate DECIMAL(12, 2) NULL,
          disposal_hourly_rate DECIMAL(12, 2) NULL,
          midnight_surcharge DECIMAL(12, 2) NULL,
          extra_stop_rate DECIMAL(12, 2) NULL,
          CONSTRAINT PK_fc_limousine_account_master_peak_rates PRIMARY KEY (period_id, vehicle_type),
          CONSTRAINT FK_fc_limousine_account_master_peak_rates_period FOREIGN KEY (period_id)
            REFERENCES dbo.fc_limousine_account_master_rates(id) ON DELETE CASCADE,
          CONSTRAINT CK_fc_limousine_account_master_peak_rates_non_negative CHECK (
            ISNULL(transfer_airport_rate, 0) >= 0 AND ISNULL(transfer_rate, 0) >= 0
            AND ISNULL(disposal_hourly_rate, 0) >= 0 AND ISNULL(midnight_surcharge, 0) >= 0
            AND ISNULL(extra_stop_rate, 0) >= 0)
        );
      END

      IF OBJECT_ID('dbo.fc_limousine_account_master_general_rates', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_account_master_general_rates (
          period_id UNIQUEIDENTIFIER NOT NULL,
          rate_key NVARCHAR(40) NOT NULL,
          amount DECIMAL(12, 2) NULL,
          CONSTRAINT PK_fc_limousine_account_master_general_rates PRIMARY KEY (period_id, rate_key),
          CONSTRAINT FK_fc_limousine_account_master_general_rates_period FOREIGN KEY (period_id)
            REFERENCES dbo.fc_limousine_account_master_rates(id) ON DELETE CASCADE,
          CONSTRAINT CK_fc_limousine_account_master_general_rates_non_negative CHECK (amount IS NULL OR amount >= 0)
        );
      END

      IF OBJECT_ID('dbo.fc_limousine_account_master_additional_charges', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_account_master_additional_charges (
          period_id UNIQUEIDENTIFIER NOT NULL,
          charge_code NVARCHAR(80) NOT NULL,
          charge DECIMAL(12, 2) NOT NULL,
          description NVARCHAR(500) NULL,
          CONSTRAINT PK_fc_limousine_account_master_additional_charges PRIMARY KEY (period_id, charge_code),
          CONSTRAINT FK_fc_limousine_account_master_additional_charges_period FOREIGN KEY (period_id)
            REFERENCES dbo.fc_limousine_account_master_rates(id) ON DELETE CASCADE,
          CONSTRAINT CK_fc_limousine_account_master_additional_charges_non_negative CHECK (charge >= 0)
        );
      END

      IF OBJECT_ID('dbo.fc_limousine_account_master_rate_documents', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_account_master_rate_documents (
          id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_account_master_rate_documents PRIMARY KEY DEFAULT NEWID(),
          period_id UNIQUEIDENTIFIER NOT NULL,
          storage_path NVARCHAR(400) NOT NULL,
          original_name NVARCHAR(400) NOT NULL,
          mime_type NVARCHAR(100) NOT NULL,
          size_bytes INT NOT NULL,
          uploaded_by INT NULL,
          created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_account_master_rate_documents_created_at DEFAULT GETDATE(),
          CONSTRAINT FK_fc_limousine_account_master_rate_documents_period FOREIGN KEY (period_id)
            REFERENCES dbo.fc_limousine_account_master_rates(id) ON DELETE CASCADE
        );
        CREATE INDEX IX_fc_limousine_account_master_rate_documents_period
          ON dbo.fc_limousine_account_master_rate_documents (period_id, created_at);
      END
    `);
    console.log('fc_limousine_account_master_rates table ready.');
  } finally {
    await pool.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
