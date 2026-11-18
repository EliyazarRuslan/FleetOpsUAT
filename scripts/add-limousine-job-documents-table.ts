/**
 * Idempotent: files attached to a limousine job (booking form, PO, itinerary).
 * One row per file of a bookings row; the bytes live in file storage under
 * `limousine-jobs/<bookingId>/`. Deleting the job deletes its rows
 * (DELETE /api/bookings/[id], same transaction); stored bytes are kept.
 *
 * Run only with explicit approval against the configured database:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-limousine-job-documents-table.ts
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
      IF OBJECT_ID('dbo.fc_limousine_job_documents', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.fc_limousine_job_documents (
          id UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_limousine_job_documents PRIMARY KEY DEFAULT NEWID(),
          -- No FK: bookings.id is not guaranteed to carry a key constraint (as fc_limousine_job_charges).
          booking_id UNIQUEIDENTIFIER NOT NULL,
          storage_path NVARCHAR(400) NOT NULL,
          original_name NVARCHAR(400) NOT NULL,
          mime_type NVARCHAR(100) NOT NULL,
          size_bytes INT NOT NULL,
          uploaded_by INT NULL,
          created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_limousine_job_documents_created_at DEFAULT GETDATE()
        );
        CREATE INDEX IX_fc_limousine_job_documents_booking ON dbo.fc_limousine_job_documents (booking_id, created_at);
      END
    `);
    console.log('fc_limousine_job_documents table ready.');
  } finally {
    await pool.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
