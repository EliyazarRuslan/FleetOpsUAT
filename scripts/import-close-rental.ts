/**
 * Import the Close Rental register from scripts/data/close-rental-seed.json
 * (parsed from the "Replacement Pool Vehicle Availability List" workbook's
 * Closed Rental List sheet) into fc_vehicle_availability with
 * source_tab = 'CLOSE_RENTAL'.
 *
 * Full replace per source_tab — same strategy as the availability importer —
 * so re-runs refresh the register without touching the other tabs.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/import-close-rental.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import sql from 'mssql';

interface SeedRow {
  category: string;
  obuUnit: string | null;
  vehicleNo: string;
  parking: string | null;
  makeModel: string | null;
  colour: string | null;
  ordDate: string | null;
  status: string | null;
  ageYears: string | null;
  mileage: string | null;
  vepInstall: string | null;
  dateOut: string | null;
  sales: string | null;
  dateReadyToReturn: string | null;
  remarks: string | null;
  cartrack: string | null;
  carParkLocation: string | null;
}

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
  const seedPath = path.join(__dirname, 'data', 'close-rental-seed.json');
  const rows: SeedRow[] = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  await pool.request().query("DELETE FROM fc_vehicle_availability WHERE source_tab = 'CLOSE_RENTAL'");

  let inserted = 0;
  for (const r of rows) {
    await pool.request()
      .input('tab', sql.NVarChar(20), 'CLOSE_RENTAL')
      .input('category', sql.NVarChar(60), r.category)
      .input('obu', sql.NVarChar(50), r.obuUnit)
      .input('veh', sql.NVarChar(20), r.vehicleNo)
      .input('mm', sql.NVarChar(255), r.makeModel)
      .input('colour', sql.NVarChar(50), r.colour)
      .input('ord', sql.NVarChar(20), r.ordDate)
      .input('status', sql.NVarChar(60), r.status)
      .input('age', sql.NVarChar(20), r.ageYears)
      .input('mileage', sql.NVarChar(120), r.mileage)
      .input('vep', sql.NVarChar(60), r.vepInstall)
      .input('date_out', sql.NVarChar(20), r.dateOut)
      .input('sales', sql.NVarChar(100), r.sales)
      .input('ready', sql.NVarChar(30), r.dateReadyToReturn)
      .input('remarks', sql.NVarChar(sql.MAX), r.remarks)
      .input('cartrack', sql.NVarChar(60), r.cartrack)
      .input('cpl', sql.NVarChar(120), r.carParkLocation)
      .input('loc', sql.NVarChar(120), r.parking)
      .query(`
        INSERT INTO fc_vehicle_availability (
          source_tab, category, obu_unit, vehicle_no, make_model, colour,
          ord_date, status, age_years, mileage, vep_install, date_out,
          sales, date_ready_to_return, remarks, cartrack, car_park_location, location
        ) VALUES (
          @tab, @category, @obu, @veh, @mm, @colour,
          @ord, @status, @age, @mileage, @vep, @date_out,
          @sales, @ready, @remarks, @cartrack, @cpl, @loc
        )
      `);
    inserted++;
  }

  console.log(`Close Rental import done: ${inserted} rows (source_tab CLOSE_RENTAL fully replaced).`);
  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
