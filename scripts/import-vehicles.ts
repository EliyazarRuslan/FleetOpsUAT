/**
 * Import vehicles from Excel files into GBCR_Platform.dbo.vehicles
 *
 * Data sources (priority order):
 *   1. CCE Fleet Listing → "Fleet Listing" (primary: 1,579 vehicles)
 *   2. Replacement Pool → "Replacement Pool" (enrich: location, OBU)
 *   3. Availability 2024 → "Vehicle" (enrich: IU number / external_id)
 *
 * Usage:
 *   npx tsx scripts/import-vehicles.ts
 *
 * Flags:
 *   --dry-run    Preview without writing to DB
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import * as XLSX from 'xlsx';
import sql from 'mssql';
import crypto from 'crypto';

// ── File paths ────────────────────────────────────────────────────────
const FILES = {
  cceFleet: '/Users/eliyazar/Downloads/CCE fleet Listing.xlsx',
  replacementPool: '/Users/eliyazar/Downloads/Replacement Pool Vehicle Availability List.xlsx',
  availability: '/Users/eliyazar/Downloads/Availability As Of 2024.xlsx',
};

const DRY_RUN = process.argv.includes('--dry-run');

// ── Types ─────────────────────────────────────────────────────────────
interface VehicleRow {
  vehicle_number: string;
  model: string;
  vehicle_type: string | null;
  vehicle_class: string | null;
  location: string | null;
  workshop_preference: string | null;
  cce_owner: string | null;
  backup_owner: string | null;
  external_id: string | null;
  fleet_source: string;
}

function cuid(): string {
  // Simple CUID-like ID using crypto
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(8).toString('hex');
  return `c${ts}${rand}`;
}

function clean(val: unknown): string | null {
  if (val === undefined || val === null || val === '') return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

function cleanVehicleNumber(raw: unknown): string | null {
  const s = clean(raw);
  if (!s) return null;
  // Remove common prefixes/suffixes, normalize whitespace
  return s.replace(/\s+/g, '').toUpperCase();
}

// ── Read CCE Fleet Listing (primary) ──────────────────────────────────
function readCceFleet(): Map<string, VehicleRow> {
  console.log('Reading CCE Fleet Listing...');
  const wb = XLSX.readFile(FILES.cceFleet);
  const ws = wb.Sheets['Fleet Listing'];
  if (!ws) {
    console.error('  Sheet "Fleet Listing" not found');
    return new Map();
  }

  const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(ws, { defval: '' });
  const vehicles = new Map<string, VehicleRow>();

  for (const row of rows) {
    const vn = cleanVehicleNumber(row['VehicleNo'] ?? row['Vehicle No'] ?? row['Vehicle No.']);
    if (!vn || vn.length < 3) continue;

    vehicles.set(vn, {
      vehicle_number: vn,
      model: clean(row['Model']) ?? 'Unknown',
      vehicle_type: clean(row['Vehicle Type']),
      vehicle_class: clean(row['Type of Vehicle']),
      location: null,
      workshop_preference: clean(row['Workshop']),
      cce_owner: clean(row['CCE Customer']),
      backup_owner: clean(row['Back Up CCE'] ?? row['Back up CCE']),
      external_id: null,
      fleet_source: 'EXCEL',
    });
  }

  console.log(`  Found ${vehicles.size} vehicles from CCE Fleet Listing`);
  return vehicles;
}

// ── Read Replacement Pool (enrich with location + OBU) ────────────────
function enrichFromReplacementPool(vehicles: Map<string, VehicleRow>): void {
  console.log('Reading Replacement Pool...');
  const wb = XLSX.readFile(FILES.replacementPool);
  const ws = wb.Sheets['Replacement Pool'];
  if (!ws) {
    console.error('  Sheet "Replacement Pool" not found');
    return;
  }

  const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(ws, { defval: '' });
  let enriched = 0;
  let added = 0;

  for (const row of rows) {
    // Headers are mangled due to merged cells — vehicle number is in __EMPTY_2 or 'Vehicle'
    const vn = cleanVehicleNumber(row['Vehicle'] ?? row['__EMPTY_2']);
    if (!vn || vn.length < 3 || !/^[A-Z]{1,3}\d{1,5}[A-Z]?$/.test(vn)) continue;

    const location = clean(row['Car Park Location'] ?? row['__EMPTY_13'] ?? row['__EMPTY_14']);
    const obu = clean(row['OBU Unit'] ?? row['__EMPTY_1']);

    if (vehicles.has(vn)) {
      const v = vehicles.get(vn)!;
      if (location && !v.location) v.location = location;
      if (obu && !v.external_id) v.external_id = obu;
      enriched++;
    } else {
      // New vehicle not in CCE listing
      vehicles.set(vn, {
        vehicle_number: vn,
        model: clean(row['Make & Model'] ?? row[' ']) ?? 'Unknown',
        vehicle_type: null,
        vehicle_class: null,
        location,
        workshop_preference: null,
        cce_owner: null,
        backup_owner: null,
        external_id: obu,
        fleet_source: 'EXCEL',
      });
      added++;
    }
  }

  console.log(`  Enriched ${enriched}, added ${added} new vehicles from Replacement Pool`);
}

// ── Read Availability "Vehicle" sheet (enrich with IU/external_id) ────
function enrichFromAvailability(vehicles: Map<string, VehicleRow>): void {
  console.log('Reading Availability (Vehicle sheet)...');
  const wb = XLSX.readFile(FILES.availability);
  const ws = wb.Sheets['Vehicle'];
  if (!ws) {
    console.error('  Sheet "Vehicle" not found');
    return;
  }

  const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(ws, { defval: '' });
  let enriched = 0;
  let added = 0;

  for (const row of rows) {
    const vn = cleanVehicleNumber(row['Vehicle No'] ?? row['Vehicle No.']);
    if (!vn || vn.length < 3) continue;

    const iu = clean(row['IU Number'] ?? row['IU No.']);
    const product = clean(row['Product']);
    const model = clean(row['Model']);
    const engineClass = clean(row['Engine Class']);

    if (vehicles.has(vn)) {
      const v = vehicles.get(vn)!;
      if (iu && !v.external_id) v.external_id = iu;
      if (product && !v.vehicle_type) v.vehicle_type = product;
      if (engineClass && !v.vehicle_class) v.vehicle_class = engineClass;
      enriched++;
    } else {
      vehicles.set(vn, {
        vehicle_number: vn,
        model: model ?? 'Unknown',
        vehicle_type: product,
        vehicle_class: engineClass,
        location: null,
        workshop_preference: null,
        cce_owner: null,
        backup_owner: null,
        external_id: iu,
        fleet_source: 'EXCEL',
      });
      added++;
    }
  }

  console.log(`  Enriched ${enriched}, added ${added} new vehicles from Availability`);
}

// ── Insert into DB ────────────────────────────────────────────────────
async function insertVehicles(vehicles: Map<string, VehicleRow>): Promise<void> {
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
  const batchId = cuid();

  try {
    // Create import batch record
    await pool.request()
      .input('id', sql.NVarChar(100), batchId)
      .input('source', sql.NVarChar(50), 'EXCEL_IMPORT')
      .input('total', sql.Int, vehicles.size)
      .query(`INSERT INTO import_batches (id, source, status, started_at, total_rows, success_rows, failed_rows)
              VALUES (@id, @source, 'RUNNING', GETDATE(), @total, 0, 0)`);

    let success = 0;
    let failed = 0;
    const errors: string[] = [];

    // Check which vehicles already exist
    const existing = await pool.request().query('SELECT vehicle_number FROM vehicles');
    const existingSet = new Set(existing.recordset.map((r: { vehicle_number: string }) => r.vehicle_number));

    for (const [vn, v] of vehicles) {
      try {
        if (existingSet.has(vn)) {
          // Update existing vehicle
          await pool.request()
            .input('vn', sql.NVarChar(50), v.vehicle_number)
            .input('model', sql.NVarChar(255), v.model)
            .input('vtype', sql.NVarChar(50), v.vehicle_type)
            .input('vclass', sql.NVarChar(50), v.vehicle_class)
            .input('loc', sql.NVarChar(255), v.location)
            .input('ws', sql.NVarChar(255), v.workshop_preference)
            .input('cce', sql.NVarChar(255), v.cce_owner)
            .input('backup', sql.NVarChar(255), v.backup_owner)
            .input('ext', sql.NVarChar(100), v.external_id)
            .input('now', sql.DateTime2, now)
            .query(`UPDATE vehicles SET
                      model = @model,
                      vehicle_type = COALESCE(@vtype, vehicle_type),
                      vehicle_class = COALESCE(@vclass, vehicle_class),
                      location = COALESCE(@loc, location),
                      workshop_preference = COALESCE(@ws, workshop_preference),
                      cce_owner = COALESCE(@cce, cce_owner),
                      backup_owner = COALESCE(@backup, backup_owner),
                      external_id = COALESCE(@ext, external_id),
                      updated_at = @now
                    WHERE vehicle_number = @vn`);
        } else {
          // Insert new vehicle
          const id = cuid();
          await pool.request()
            .input('id', sql.NVarChar(100), id)
            .input('vn', sql.NVarChar(50), v.vehicle_number)
            .input('model', sql.NVarChar(255), v.model)
            .input('vtype', sql.NVarChar(50), v.vehicle_type)
            .input('vclass', sql.NVarChar(50), v.vehicle_class)
            .input('loc', sql.NVarChar(255), v.location)
            .input('ws', sql.NVarChar(255), v.workshop_preference)
            .input('cce', sql.NVarChar(255), v.cce_owner)
            .input('backup', sql.NVarChar(255), v.backup_owner)
            .input('ext', sql.NVarChar(100), v.external_id)
            .input('src', sql.NVarChar(32), v.fleet_source)
            .input('now', sql.DateTime2, now)
            .query(`INSERT INTO vehicles (id, vehicle_number, model, vehicle_type, vehicle_class,
                      location, workshop_preference, cce_owner, backup_owner, external_id,
                      fleet_source, created_at, updated_at)
                    VALUES (@id, @vn, @model, @vtype, @vclass, @loc, @ws, @cce, @backup, @ext, @src, @now, @now)`);
        }
        success++;
      } catch (err) {
        failed++;
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${vn}: ${msg}`);
        if (errors.length <= 5) console.error(`  Error for ${vn}: ${msg}`);
      }
    }

    // Update batch record
    const summary = errors.length > 0
      ? `${success} inserted/updated, ${failed} failed. First errors: ${errors.slice(0, 3).join('; ')}`
      : `${success} vehicles imported successfully`;

    await pool.request()
      .input('id', sql.NVarChar(100), batchId)
      .input('success', sql.Int, success)
      .input('failed', sql.Int, failed)
      .input('summary', sql.NVarChar(1000), summary.slice(0, 1000))
      .query(`UPDATE import_batches SET status = 'COMPLETED', completed_at = GETDATE(),
                success_rows = @success, failed_rows = @failed, summary = @summary
              WHERE id = @id`);

    console.log(`\nImport complete:`);
    console.log(`  Total:   ${vehicles.size}`);
    console.log(`  Success: ${success}`);
    console.log(`  Failed:  ${failed}`);
    console.log(`  Batch:   ${batchId}`);
  } finally {
    await pool.close();
  }
}

// ── Main ──────────────────────────────────────────────────────────────
async function main() {
  console.log('=== FleetOps Vehicle Import ===\n');

  // Step 1: Read primary source
  const vehicles = readCceFleet();

  // Step 2: Enrich from secondary sources
  enrichFromReplacementPool(vehicles);
  enrichFromAvailability(vehicles);

  console.log(`\nTotal unique vehicles: ${vehicles.size}`);

  // Stats
  const withCce = [...vehicles.values()].filter(v => v.cce_owner).length;
  const withLocation = [...vehicles.values()].filter(v => v.location).length;
  const withExternalId = [...vehicles.values()].filter(v => v.external_id).length;
  console.log(`  With CCE owner:   ${withCce}`);
  console.log(`  With location:    ${withLocation}`);
  console.log(`  With external ID: ${withExternalId}`);

  if (DRY_RUN) {
    console.log('\n--dry-run: No database writes performed.');
    // Print first 5 as sample
    const sample = [...vehicles.values()].slice(0, 5);
    console.log('\nSample vehicles:');
    for (const v of sample) {
      console.log(`  ${v.vehicle_number} | ${v.model} | ${v.vehicle_type ?? '-'} | CCE: ${v.cce_owner ?? '-'}`);
    }
    return;
  }

  // Step 3: Insert into DB
  await insertVehicles(vehicles);
}

main().catch((err) => {
  console.error('Import failed:', err);
  process.exit(1);
});
