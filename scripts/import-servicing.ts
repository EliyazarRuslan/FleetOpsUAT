/**
 * Import servicing data from CCE Fleet Listing "Fleet Listing" sheet.
 *
 * Usage:
 *   npx tsx scripts/import-servicing.ts
 *   npx tsx scripts/import-servicing.ts --dry-run
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import * as XLSX from 'xlsx';
import sql from 'mssql';
import crypto from 'crypto';

const FILE = '/Users/eliyazar/Downloads/CCE fleet Listing.xlsx';
const DRY_RUN = process.argv.includes('--dry-run');

function cuid(): string {
  return `c${Date.now().toString(36)}${crypto.randomBytes(8).toString('hex')}`;
}

function clean(val: unknown): string | null {
  if (val === undefined || val === null || val === '') return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

/** Convert Excel serial date to JS Date */
function excelDate(serial: unknown): Date | null {
  if (typeof serial !== 'number' || serial < 1000) return null;
  // Excel epoch: Jan 1, 1900 (with the 1900 leap year bug)
  const epoch = new Date(1899, 11, 30);
  return new Date(epoch.getTime() + serial * 86_400_000);
}

function cleanVehicleNumber(raw: unknown): string | null {
  const s = clean(raw);
  if (!s) return null;
  return s.replace(/\s+/g, '').toUpperCase();
}

interface ServicingRow {
  vehicleNumber: string;
  intervalMonths: number | null;
  intervalKm: number | null;
  lastServiceDate: Date | null;
  lastServiceKm: number | null;
  nextServiceDate: Date | null;
  nextServiceKm: number | null;
  workshopName: string | null;
  cannotMiss: string | null;
  overdueLevel: string | null;
}

function parseFleetListing(): ServicingRow[] {
  console.log('Reading CCE Fleet Listing → Fleet Listing...');
  const wb = XLSX.readFile(FILE);
  const ws = wb.Sheets['Fleet Listing'];
  if (!ws) {
    console.error('  Sheet "Fleet Listing" not found');
    return [];
  }

  const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(ws, { defval: '' });
  const results: ServicingRow[] = [];

  for (const row of rows) {
    const vn = cleanVehicleNumber(row['VehicleNo']);
    if (!vn || vn.length < 3) continue;

    const intervalMonths = typeof row['Servicing Interval (Months)'] === 'number'
      ? row['Servicing Interval (Months)'] as number : null;
    const intervalKm = typeof row['Servicing Interval (KM)'] === 'number'
      ? row['Servicing Interval (KM)'] as number : null;

    const lastServiceDate = excelDate(row['Last Servicing Date']);
    const lastServiceKm = typeof row['Last Servicing Mileage'] === 'number'
      ? row['Last Servicing Mileage'] as number : null;

    // "Next Servicing  Date" (note double space in Excel header)
    const nextServiceDate = excelDate(row['Next Servicing  Date'] ?? row['Next Servicing Date']);
    const nextServiceKm = typeof row['Next Servicing Mileage'] === 'number'
      ? row['Next Servicing Mileage'] as number : null;

    // If no next service date, compute from last + interval
    let computedNext = nextServiceDate;
    if (!computedNext && lastServiceDate && intervalMonths) {
      computedNext = new Date(lastServiceDate);
      computedNext.setMonth(computedNext.getMonth() + intervalMonths);
    }

    if (!lastServiceDate && !computedNext) continue; // No useful data

    results.push({
      vehicleNumber: vn,
      intervalMonths,
      intervalKm,
      lastServiceDate,
      lastServiceKm,
      nextServiceDate: computedNext,
      nextServiceKm,
      workshopName: clean(row['Workshop']),
      cannotMiss: clean(row['Servicing\nCannot Miss']),
      overdueLevel: clean(row['Servicing Over Due']),
    });
  }

  console.log(`  Parsed ${results.length} vehicles with servicing data`);
  return results;
}

async function insertServicing(rows: ServicingRow[]): Promise<void> {
  const config: sql.config = {
    server: process.env.DB_SERVER || '',
    database: process.env.DB_NAME || '',
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD,
    port: parseInt(process.env.DB_PORT || '1433'),
    options: { encrypt: true, trustServerCertificate: true },
    requestTimeout: 60000,
  };

  const pool = await sql.connect(config);
  const now = new Date();

  try {
    // Build vehicle number → id lookup
    const vehicles = await pool.request().query('SELECT id, vehicle_number FROM vehicles');
    const vehicleMap = new Map(
      vehicles.recordset.map((r: { id: string; vehicle_number: string }) => [r.vehicle_number, r.id]),
    );

    // Clear existing servicing data (full reimport)
    await pool.request().query('DELETE FROM vehicle_servicing');

    let success = 0;
    let skipped = 0;
    let failed = 0;

    for (const row of rows) {
      const vehicleId = vehicleMap.get(row.vehicleNumber);
      if (!vehicleId) {
        skipped++;
        continue;
      }

      try {
        await pool.request()
          .input('id', sql.NVarChar(100), cuid())
          .input('vid', sql.NVarChar(100), vehicleId)
          .input('type', sql.NVarChar(50), 'PERIODIC')
          .input('intMo', sql.Int, row.intervalMonths)
          .input('intKm', sql.Int, row.intervalKm)
          .input('lastDate', sql.DateTime2, row.lastServiceDate)
          .input('lastKm', sql.Int, row.lastServiceKm)
          .input('nextDate', sql.DateTime2, row.nextServiceDate)
          .input('nextKm', sql.Int, row.nextServiceKm)
          .input('ws', sql.NVarChar(255), row.workshopName)
          .input('src', sql.NVarChar(50), 'EXCEL_IMPORT')
          .input('now', sql.DateTime2, now)
          .query(`INSERT INTO vehicle_servicing
                    (id, vehicle_id, servicing_type, interval_months, interval_km,
                     last_service_date, last_service_km, next_service_date, next_service_km,
                     workshop_name, source, created_at, updated_at)
                  VALUES (@id, @vid, @type, @intMo, @intKm, @lastDate, @lastKm,
                     @nextDate, @nextKm, @ws, @src, @now, @now)`);
        success++;
      } catch (err) {
        failed++;
        if (failed <= 3) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`  Error for ${row.vehicleNumber}: ${msg}`);
        }
      }
    }

    console.log(`\nServicing import complete:`);
    console.log(`  Success: ${success}`);
    console.log(`  Skipped: ${skipped} (vehicle not in DB)`);
    console.log(`  Failed:  ${failed}`);
  } finally {
    await pool.close();
  }
}

async function main() {
  console.log('=== FleetOps Servicing Data Import ===\n');

  const rows = parseFleetListing();

  // Stats
  const withNext = rows.filter(r => r.nextServiceDate).length;
  const withLast = rows.filter(r => r.lastServiceDate).length;
  const cannotMiss = rows.filter(r => r.cannotMiss).length;
  const overdue = rows.filter(r => r.overdueLevel?.includes('Overdue')).length;

  console.log(`\nStats:`);
  console.log(`  With next service date: ${withNext}`);
  console.log(`  With last service date: ${withLast}`);
  console.log(`  Cannot-miss customers:  ${cannotMiss}`);
  console.log(`  Currently overdue:      ${overdue}`);

  if (DRY_RUN) {
    console.log('\n--dry-run: No database writes.');
    const sample = rows.slice(0, 5);
    for (const r of sample) {
      console.log(`  ${r.vehicleNumber} | interval: ${r.intervalMonths}mo/${r.intervalKm}km | next: ${r.nextServiceDate?.toISOString().slice(0, 10) ?? 'N/A'} | ${r.overdueLevel ?? 'ok'}`);
    }
    return;
  }

  await insertServicing(rows);
}

main().catch(err => {
  console.error('Import failed:', err);
  process.exit(1);
});
