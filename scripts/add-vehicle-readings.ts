/**
 * Idempotent migration: dashboard readings (mileage + fuel/EV level + photo).
 *
 *   fc_vehicle_readings        one row per (job, role, checkpoint, visit seq)
 *   fc_vehicle_reading_photos  the dashboard photo, keyed by client_reading_id
 *                              (uploads after the reading, online or offline)
 *
 * MUST run before the code that reads these tables deploys — the mobile job
 * card query reads fc_vehicle_readings.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-vehicle-readings.ts
 */
import sql from 'mssql';

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/);
  if (!m) throw new Error('Bad DATABASE_URL');
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(
    paramStr.split(';').filter(Boolean).map((kv) => {
      const i = kv.indexOf('=');
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  return {
    server, port: Number(portStr), database: params.database,
    user: params.user, password: params.password,
    options: {
      encrypt: params.encrypt !== 'false',
      trustServerCertificate: params.trustServerCertificate === 'true',
      enableArithAbort: true,
    },
    requestTimeout: 120_000,
  } satisfies sql.config;
}

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  await pool.request().query(`
    IF OBJECT_ID('fc_vehicle_readings', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_vehicle_readings (
        id                INT IDENTITY(1,1) PRIMARY KEY,
        job_id            NVARCHAR(100) NOT NULL,
        visit_seq         INT NULL,
        role              VARCHAR(12)   NOT NULL,  -- USER | REPLACEMENT
        stage             VARCHAR(12)   NOT NULL,  -- START | HANDOVER | RETURN (CHECKPOINT is reserved in T-SQL)
        vehicle_no        NVARCHAR(20)  NULL,
        odometer_km       INT           NOT NULL,
        energy            VARCHAR(4)    NOT NULL,  -- FUEL | EV
        fuel_eighths      TINYINT       NULL,      -- 0 (E) .. 8 (F)
        battery_pct       TINYINT       NULL,      -- 0 .. 100
        photo_taken_at    DATETIME2     NULL,      -- picked file's own date
        client_reading_id NVARCHAR(100) NOT NULL,
        mobile_user_id    NVARCHAR(100) NOT NULL,
        captured_by       NVARCHAR(255) NULL,
        captured_at       DATETIME2     NOT NULL CONSTRAINT df_fc_vehicle_readings_at DEFAULT GETDATE()
      );
      CREATE INDEX IX_fc_vehicle_readings_job ON fc_vehicle_readings(job_id);
      CREATE UNIQUE INDEX UX_fc_vehicle_readings_client ON fc_vehicle_readings(mobile_user_id, client_reading_id);
    END
  `);
  console.log('fc_vehicle_readings ready.');

  await pool.request().query(`
    IF OBJECT_ID('fc_vehicle_reading_photos', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_vehicle_reading_photos (
        id                INT IDENTITY(1,1) PRIMARY KEY,
        client_reading_id NVARCHAR(100) NOT NULL,
        mobile_user_id    NVARCHAR(100) NOT NULL,
        url               NVARCHAR(500) NOT NULL,
        created_at        DATETIME2     NOT NULL CONSTRAINT df_fc_vehicle_reading_photos_at DEFAULT GETDATE()
      );
      CREATE INDEX IX_fc_vehicle_reading_photos_key ON fc_vehicle_reading_photos(mobile_user_id, client_reading_id);
    END
  `);
  console.log('fc_vehicle_reading_photos ready.');

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
