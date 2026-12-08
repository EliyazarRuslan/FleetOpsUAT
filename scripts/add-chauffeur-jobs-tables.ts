/**
 * Idempotent migration: Chauffeur jobs (Limousine page → Chauffeur).
 *
 *   fc_chauffeur_jobs         — one row per chauffeur job: code (C + YYMMDD and
 *                               day's number in base 32), date, start / end time, driver,
 *                               location, Entering Malaysia, notes, status, and
 *                               the cancellation % (NULL = not cancelled).
 *   fc_chauffeur_job_charges  — its charge lines (same shape as the Limousine
 *                               job charges), SGD DECIMAL(12,2).
 *
 * Deleting a chauffeur job deletes its charge lines (same transaction, API).
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-chauffeur-jobs-tables.ts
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
    IF OBJECT_ID('dbo.fc_chauffeur_jobs', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.fc_chauffeur_jobs (
        id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_chauffeur_jobs PRIMARY KEY DEFAULT NEWID(),
        job_code NVARCHAR(12) NOT NULL CONSTRAINT UQ_fc_chauffeur_jobs_code UNIQUE,
        account_id NVARCHAR(50) NULL,                 -- the Limousine account (see alter-chauffeur-jobs-v2.ts)
        account_name NVARCHAR(200) NULL,
        customer_name NVARCHAR(200) NULL,
        customer_phone NVARCHAR(30) NULL,
        job_date DATE NOT NULL,
        start_time CHAR(5) NOT NULL,                  -- HH:MM
        end_time CHAR(5) NOT NULL,                    -- HH:MM; at or before start = next day
        driver_name NVARCHAR(200) NULL,
        location NVARCHAR(300) NULL,
        entering_malaysia BIT NOT NULL CONSTRAINT DF_fc_chauffeur_jobs_entering DEFAULT 0,
        notes NVARCHAR(2000) NULL,
        status VARCHAR(20) NOT NULL CONSTRAINT DF_fc_chauffeur_jobs_status DEFAULT 'PENDING',
        cancellation_percent INT NULL CONSTRAINT CK_fc_chauffeur_jobs_cancel CHECK (cancellation_percent IS NULL OR cancellation_percent IN (0, 50, 100)),
        created_by INT NULL,
        created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_chauffeur_jobs_created_at DEFAULT GETDATE(),
        updated_by INT NULL,
        updated_at DATETIME2 NULL
      );
    END
  `);
  await pool.request().query(`
    IF OBJECT_ID('dbo.fc_chauffeur_job_charges', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.fc_chauffeur_job_charges (
        id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_chauffeur_job_charges PRIMARY KEY DEFAULT NEWID(),
        job_id UNIQUEIDENTIFIER NOT NULL,
        line_no INT NOT NULL,
        charge_type NVARCHAR(30) NOT NULL
          CONSTRAINT CK_fc_chauffeur_job_charges_type CHECK (charge_type IN (
            'BASE_FARE', 'CHAUFFEUR', 'ADDITIONAL_ITEM', 'ADDITIONAL_HOURS', 'WAITING_TIME', 'MIDNIGHT_SURCHARGE',
            'EXTRA_STOP', 'PARKING', 'ERP_TOLL', 'OTHER')),
        description NVARCHAR(2000) NULL,
        amount DECIMAL(12, 2) NOT NULL CONSTRAINT CK_fc_chauffeur_job_charges_amount CHECK (amount >= 0),
        created_by INT NULL,
        created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_chauffeur_job_charges_created_at DEFAULT GETDATE(),
        CONSTRAINT UQ_fc_chauffeur_job_charges_line UNIQUE (job_id, line_no)
      );
    END
  `);
  console.log('fc_chauffeur_jobs and fc_chauffeur_job_charges tables ready.');
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
