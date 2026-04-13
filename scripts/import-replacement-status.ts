/**
 * Import replacement pool status from Replacement Pool Vehicle Availability List.xlsx
 *
 * Parses the "Replacement Pool" sheet and creates vehicle_statuses records.
 *
 * Usage:
 *   npx tsx scripts/import-replacement-status.ts
 *   npx tsx scripts/import-replacement-status.ts --dry-run
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import * as XLSX from 'xlsx';
import sql from 'mssql';
import crypto from 'crypto';

const FILE = '/Users/eliyazar/Downloads/Replacement Pool Vehicle Availability List.xlsx';
const DRY_RUN = process.argv.includes('--dry-run');

function cuid(): string {
  return `c${Date.now().toString(36)}${crypto.randomBytes(8).toString('hex')}`;
}

function clean(val: unknown): string | null {
  if (val === undefined || val === null || val === '') return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

interface StatusRow {
  vehicleNumber: string;
  statusCode: string;
  allocation: string | null;
  model: string | null;
}

function mapStatus(raw: string): string {
  const s = raw.toLowerCase().trim();
  if (s === 'available') return 'AVAILABLE';
  if (s === 'workshop') return 'WORKSHOP';
  if (s.includes('replacement')) return 'REPLACEMENT_OUT';
  if (s.includes('short term')) return 'SHORT_TERM';
  if (s.includes('reserved')) return 'RESERVED';
  if (s.includes('pending')) return 'PENDING_CLOSE';
  return 'UNKNOWN';
}

function parseReplacementPool(): StatusRow[] {
  console.log('Reading Replacement Pool...');
  const wb = XLSX.readFile(FILE);
  const ws = wb.Sheets['Replacement Pool'];
  if (!ws) {
    console.error('  Sheet not found');
    return [];
  }

  const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(ws, { defval: '' });
  const statuses: StatusRow[] = [];

  for (const row of rows) {
    const vn = clean(row['__EMPTY_2']);
    if (!vn || !/^[A-Z]{1,3}\d{1,5}[A-Z]?$/.test(vn.replace(/\s/g, '').toUpperCase())) continue;

    const rawStatus = clean(row['41']);
    if (!rawStatus) continue;

    statuses.push({
      vehicleNumber: vn.replace(/\s/g, '').toUpperCase(),
      statusCode: mapStatus(rawStatus),
      allocation: clean(row['__EMPTY']),
      model: clean(row[' ']),
    });
  }

  // Also parse Closed Rental List
  const cls = wb.Sheets['Closed Rental List'];
  if (cls) {
    const clsRows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(cls, { defval: '' });
    for (const row of clsRows) {
      // Try to find vehicle number in various columns
      for (const key of Object.keys(row)) {
        const val = clean(row[key]);
        if (val && /^[A-Z]{2,3}\d{3,4}[A-Z]$/.test(val)) {
          statuses.push({
            vehicleNumber: val,
            statusCode: 'PENDING_CLOSE',
            allocation: null,
            model: null,
          });
          break;
        }
      }
    }
  }

  return statuses;
}

async function insertStatuses(statuses: StatusRow[]): Promise<void> {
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
    // Build vehicle lookup
    const vehicles = await pool.request().query('SELECT id, vehicle_number FROM vehicles');
    const vehicleMap = new Map(
      vehicles.recordset.map((r: { id: string; vehicle_number: string }) => [r.vehicle_number, r.id]),
    );

    let success = 0;
    let skipped = 0;
    let failed = 0;

    for (const s of statuses) {
      const vehicleId = vehicleMap.get(s.vehicleNumber);
      if (!vehicleId) {
        skipped++;
        continue;
      }

      try {
        // Mark any existing current status as not current
        await pool.request()
          .input('vid', sql.NVarChar(100), vehicleId)
          .query('UPDATE vehicle_statuses SET is_current = 0 WHERE vehicle_id = @vid AND is_current = 1');

        // Insert new current status
        await pool.request()
          .input('id', sql.NVarChar(100), cuid())
          .input('vid', sql.NVarChar(100), vehicleId)
          .input('code', sql.NVarChar(50), s.statusCode)
          .input('label', sql.NVarChar(255), s.allocation)
          .input('source', sql.NVarChar(50), 'SYSTEM')
          .input('now', sql.DateTime2, now)
          .query(`INSERT INTO vehicle_statuses (id, vehicle_id, code, label, source, is_current, effective_at, refreshed_at, created_at)
                  VALUES (@id, @vid, @code, @label, @source, 1, @now, @now, @now)`);
        success++;
      } catch (err) {
        failed++;
        if (failed <= 3) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`  Error for ${s.vehicleNumber}: ${msg}`);
        }
      }
    }

    console.log(`\nStatus import complete:`);
    console.log(`  Success: ${success}`);
    console.log(`  Skipped: ${skipped} (vehicle not in DB)`);
    console.log(`  Failed:  ${failed}`);
  } finally {
    await pool.close();
  }
}

async function main() {
  console.log('=== FleetOps Replacement Status Import ===\n');

  const statuses = parseReplacementPool();

  // Deduplicate by vehicle number (keep last occurrence)
  const deduped = new Map<string, StatusRow>();
  for (const s of statuses) deduped.set(s.vehicleNumber, s);
  const unique = [...deduped.values()];

  console.log(`\nTotal statuses parsed: ${statuses.length}`);
  console.log(`Unique vehicles:       ${unique.length}`);

  const byStatus = new Map<string, number>();
  for (const s of unique) byStatus.set(s.statusCode, (byStatus.get(s.statusCode) ?? 0) + 1);
  console.log('By status:', Object.fromEntries(byStatus));

  if (DRY_RUN) {
    console.log('\n--dry-run: No database writes.');
    return;
  }

  await insertStatuses(unique);
}

main().catch(err => {
  console.error('Import failed:', err);
  process.exit(1);
});
