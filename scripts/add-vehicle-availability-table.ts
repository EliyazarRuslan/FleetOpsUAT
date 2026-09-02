/**
 * Idempotent migration: create fc_vehicle_availability + its two indexes.
 *
 * Backing table for the standalone Vehicle Availability module — a flattened
 * snapshot of the "Availability As Of" workbook (3 tabs: AVAILABLE / LOUST /
 * LONG_TERM). All value columns are NVARCHAR text (sparse Excel data); the
 * importer (scripts/import-vehicle-availability-from-sheet.ts) does a full
 * replace per source_tab.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local tsx -r dotenv/config scripts/add-vehicle-availability-table.ts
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
    IF OBJECT_ID('fc_vehicle_availability', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_vehicle_availability (
        id INT IDENTITY(1,1) PRIMARY KEY,
        source_tab NVARCHAR(20) NOT NULL,
        category NVARCHAR(60) NULL,
        parking NVARCHAR(60) NULL,
        obu_unit NVARCHAR(50) NULL,
        vehicle_no NVARCHAR(20) NOT NULL,
        make_model NVARCHAR(255) NULL,
        colour NVARCHAR(50) NULL,
        ord_date NVARCHAR(20) NULL,
        status NVARCHAR(60) NULL,
        age_years NVARCHAR(20) NULL,
        mileage NVARCHAR(120) NULL,
        contract_end_date NVARCHAR(20) NULL,
        vep_install NVARCHAR(60) NULL,
        date_out NVARCHAR(20) NULL,
        days_out NVARCHAR(20) NULL,
        date_ready_to_return NVARCHAR(30) NULL,
        remarks NVARCHAR(MAX) NULL,
        cartrack NVARCHAR(60) NULL,
        car_park_location NVARCHAR(120) NULL,
        in_car_camera NVARCHAR(60) NULL,
        ownership NVARCHAR(120) NULL,
        location NVARCHAR(120) NULL,
        replacement_info NVARCHAR(400) NULL,
        le NVARCHAR(60) NULL,
        customer NVARCHAR(255) NULL,
        reservation_date NVARCHAR(40) NULL,
        test_drive_datetime NVARCHAR(60) NULL,
        roll_out_date NVARCHAR(40) NULL,
        rental_period_st NVARCHAR(120) NULL,
        rental_period_lt NVARCHAR(120) NULL,
        company NVARCHAR(255) NULL,
        sales NVARCHAR(100) NULL,
        created_at DATETIME2 DEFAULT SYSUTCDATETIME(),
        updated_at DATETIME2 DEFAULT SYSUTCDATETIME()
      );
    END
  `);
  console.log('fc_vehicle_availability table ready.');

  for (const [name, cols] of [
    ['IX_fc_vehicle_availability_source_tab_category', '(source_tab, category)'],
    ['IX_fc_vehicle_availability_vehicle_no', '(vehicle_no)'],
  ] as const) {
    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = '${name}' AND object_id = OBJECT_ID('fc_vehicle_availability')
      )
      BEGIN
        CREATE INDEX ${name} ON fc_vehicle_availability ${cols};
      END
    `);
    console.log(`${name} ready.`);
  }

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
