/**
 * One-off import: load the "Replacement Pool" sheet from the availability
 * workbook into fc_replacement_pool. Skips section-divider rows (no vehicle
 * in column C), cleans Excel error artifacts (#N/A, #REF!), parses dates.
 *
 * Run: npx tsx scripts/import-replacement-pool.ts [path-to-xlsx]
 * Idempotent per vehicle: existing vehicle rows are skipped.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { readWorkbook } from '../src/lib/spreadsheet';
import sql from 'mssql';
import { getPool } from '../src/lib/db';

const FILE =
  process.argv[2] ??
  '/Users/eliyazar/Downloads/Replacement Pool Vehicle Availability List.xlsx';

function clean(v: unknown): string | null {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  if (!s || s === '#N/A' || s === '#REF!' || s === '#VALUE!') return null;
  return s;
}

function cleanDate(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  return null;
}

async function main() {
  const wb = await readWorkbook(fs.readFileSync(FILE), { dates: 'date' });
  const ws = wb.sheets.get('Replacement Pool');
  if (!ws) throw new Error('Sheet "Replacement Pool" not found');
  const rows: unknown[][] = ws.rows;

  const pool = await getPool();
  const existing = await pool.request().query('SELECT vehicle FROM fc_replacement_pool');
  const seen = new Set(existing.recordset.map((r) => String(r.vehicle).toUpperCase()));

  let inserted = 0;
  let skipped = 0;

  // Header is row index 3; data starts at index 4.
  for (let i = 4; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const vehicle = clean(r[2]);
    if (!vehicle) continue; // section divider / blank row
    if (seen.has(vehicle.toUpperCase())) {
      skipped++;
      continue;
    }
    seen.add(vehicle.toUpperCase());

    await pool.request()
      .input('id', sql.NVarChar(100), `rp_${randomBytes(12).toString('hex')}`)
      .input('allocation', sql.NVarChar(100), clean(r[0]))
      .input('obu_unit', sql.NVarChar(100), clean(r[1]))
      .input('vehicle', sql.NVarChar(50), vehicle)
      .input('make_model', sql.NVarChar(255), clean(r[3]))
      .input('colour', sql.NVarChar(50), clean(r[4]))
      .input('ord', sql.Date, cleanDate(r[5]))
      .input('status', sql.NVarChar(100), clean(r[6]) ?? 'Available')
      .input('new_remarks', sql.NVarChar(1000), clean(r[7]))
      .input('vep_install', sql.NVarChar(50), clean(r[8]))
      .input('date_out', sql.Date, cleanDate(r[9]))
      // r[10] = "No of Days Out" (computed in app) · r[11] = blank column L
      .input('date_ready_to_return', sql.Date, cleanDate(r[12]))
      .input('remarks', sql.NVarChar(2000), clean(r[13]))
      .input('car_park_location', sql.NVarChar(255), clean(r[14]))
      .input('car_park_driver', sql.NVarChar(255), clean(r[15]))
      .query(`
        INSERT INTO fc_replacement_pool (
          id, allocation, obu_unit, vehicle, make_model, colour, ord, status,
          new_remarks, vep_install, date_out, date_ready_to_return, remarks,
          car_park_location, car_park_driver, created_at, updated_at
        ) VALUES (
          @id, @allocation, @obu_unit, @vehicle, @make_model, @colour, @ord, @status,
          @new_remarks, @vep_install, @date_out, @date_ready_to_return, @remarks,
          @car_park_location, @car_park_driver, GETDATE(), GETDATE()
        )
      `);
    inserted++;
  }

  console.log(`✓ inserted ${inserted} vehicles, skipped ${skipped} existing`);
  process.exit(0);
}

main().catch((e) => {
  console.error('import failed:', e);
  process.exit(1);
});
