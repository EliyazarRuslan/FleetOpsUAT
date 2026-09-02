/**
 * Idempotent migration: add `parking` to fc_vehicle_availability.
 *
 * The ops workbook ("Availability As Of 2024.xlsx") gained a "Parking" column —
 * the car-park level a vehicle sits on ("TPY Lv3", "TYP LV4", "R", "S", "3"…) —
 * at column B on the "Available  ST  TD  Workshop" sheet and column D on
 * "LOUST". Both the Data Load importer
 * (src/server/imports/vehicleAvailabilityUploadImport.ts) and the seeding
 * script (scripts/import-vehicle-availability-from-sheet.ts) write it here.
 * Until this has run, the Data Load commit still succeeds but skips Parking
 * and surfaces a warning.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local tsx -r dotenv/config scripts/add-vehicle-availability-parking-column.ts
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
    IF NOT EXISTS (
      SELECT 1 FROM sys.columns
      WHERE object_id = OBJECT_ID('fc_vehicle_availability') AND name = 'parking'
    )
    BEGIN
      ALTER TABLE fc_vehicle_availability ADD parking NVARCHAR(60) NULL;
    END
  `);

  console.log('fc_vehicle_availability.parking ready.');
  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
