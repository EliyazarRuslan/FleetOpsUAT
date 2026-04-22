/**
 * Import Accident Backlog with 6 sections from CCE Fleet Listing Excel.
 * Usage: npx tsx scripts/import-accidents.ts [--dry-run]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import sql from 'mssql';
import crypto from 'crypto';

const EXCEL_PATH = '/Users/eliyazar/Downloads/CCE fleet Listing.xlsx';
const DRY_RUN = process.argv.includes('--dry-run');

function cuid(): string { return `c${Date.now().toString(36)}${crypto.randomBytes(8).toString('hex')}`; }
function clean(val: unknown): string { if (val === undefined || val === null || val === '') return ''; const s = String(val).trim(); if (s === '#N/A' || s === '#REF!' || s === '#DIV/0!') return ''; return s; }
function excelDate(serial: unknown): string { if (typeof serial !== 'number' || serial < 1000) return String(serial ?? ''); const epoch = new Date(1899, 11, 30); const d = new Date(epoch.getTime() + serial * 86_400_000); return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' }); }

const SECTION_MARKERS = [
  'AETOS',
  'CERTIS',
  'PENDING FOR ARRANGEMENT',
  'REPAIR DONE',
  'TO CHECK',
  'Repudiate',
];

const COL_MAP: Record<number, { db: string; isDate?: boolean }> = {
  0: { db: 'sn' },
  1: { db: 'mx_accident_no' },
  2: { db: 'order_id' },
  3: { db: 'vehicle_number' },
  4: { db: 'date_of_accident', isDate: true },
  5: { db: 'reporting_date', isDate: true },
  6: { db: 'cce' },
  7: { db: 'claim_type' },
  8: { db: 'description' },
  9: { db: 'excess_amount' },
  10: { db: 'cx_invoice_no' },
  11: { db: 'undertaking_letter' },
  12: { db: 'repair_remarks' },
  13: { db: 'action_follow_up' },
  14: { db: 'remarks' },
  15: { db: 'workshop' },
  // 16 = Est Ready Date (DATETIME2 col — skip, store in remarks)
  17: { db: 'est_no_of_days' },
  18: { db: 'date_in_ws_raw' },
  19: { db: 'days_in_workshop' },
  20: { db: 'date_return_raw' },
  21: { db: 'no_of_rpl_days' },
  22: { db: 'reason_long_repair' },
  23: { db: 'tp_insurance' },
  24: { db: 'surveyor_given_day' },
  25: { db: 'towing_claim_tp' },
  26: { db: 'driver_user' },
  27: { db: 'customer' },
  28: { db: 'current_customer' },
  // 29 = Vehicle (duplicate of col 3)
  30: { db: 'sale' },
  31: { db: 'sale_code' },
  32: { db: 'next_svc_date', isDate: false },
  33: { db: 'servicing_days_to_due' },
  34: { db: 'vehicle_type' },
  35: { db: 'tm_excess' },
  36: { db: 'customer_od_excess' },
  37: { db: 'customer_tp_excess' },
  38: { db: 'mx_status' },
  // 39 = date column header (skip)
  40: { db: 'mx_acc_excess_customer' },
  41: { db: 'mx_od_excess' },
  42: { db: 'mx_tp_excess' },
};

const dbConfig: sql.config = {
  server: 'GBITR01V.goldbell.com.sg', port: 1433, database: 'GBCR_Platform',
  user: process.env.DB_USER || 'ReadUser', password: process.env.DB_PASSWORD || 'G0ldBell123',
  options: { encrypt: false, trustServerCertificate: true },
};

async function main() {
  console.log('📥 Accident Backlog Import (6 sections)');
  console.log(`   Mode: ${DRY_RUN ? '🔍 DRY RUN' : '💾 LIVE'}\n`);

  const buf = readFileSync(EXCEL_PATH);
  const wb = XLSX.read(buf, { type: 'buffer' });
  const ws = wb.Sheets['Accident Backlog'];
  if (!ws) throw new Error('Sheet not found');
  const range = XLSX.utils.decode_range(ws['!ref']!);

  // Get vehicle lookup for FK
  const pool = await sql.connect(dbConfig);
  const vehResult = await pool.request().query('SELECT id, vehicle_number FROM vehicles');
  const vehMap = new Map<string, string>();
  for (const r of vehResult.recordset) vehMap.set(r.vehicle_number.trim().toUpperCase(), r.id);
  console.log(`   Vehicle lookup: ${vehMap.size}\n`);

  let currentSection = 'Active Backlog';
  const rows: Record<string, unknown>[] = [];

  for (let r = 0; r <= range.e.r; r++) {
    const cellA = ws[XLSX.utils.encode_cell({ r, c: 0 })];
    const aVal = cellA?.v ? String(cellA.v).trim() : '';

    // Detect section headers
    if (aVal && isNaN(Number(aVal)) && aVal !== '#REF!' && aVal !== 'SN' && aVal !== 'S/N') {
      // Check if it's a known section marker
      const isSection = SECTION_MARKERS.some(m => aVal.toUpperCase().includes(m.toUpperCase()));
      if (isSection) {
        currentSection = aVal;
        continue;
      }
    }

    // Skip header rows
    if (aVal === 'SN' || aVal === 'S/N') continue;

    // Need vehicle number in col D
    const cellD = ws[XLSX.utils.encode_cell({ r, c: 3 })];
    const vn = cellD?.v ? clean(cellD.v).toUpperCase().trim() : '';
    if (!vn || vn.length < 3) continue;

    const vehicleId = vehMap.get(vn) ?? null;

    const row: Record<string, unknown> = {
      id: cuid(),
      vehicle_id: vehicleId,
      vehicle_number: vn,
      section: currentSection,
    };

    for (const [colIdx, config] of Object.entries(COL_MAP)) {
      const cell = ws[XLSX.utils.encode_cell({ r, c: parseInt(colIdx) })];
      if (!cell?.v && cell?.v !== 0) { row[config.db] = null; continue; }
      const val = clean(cell.v);
      if (!val) { row[config.db] = null; continue; }
      if (config.isDate) {
        row[config.db] = typeof cell.v === 'number' ? excelDate(cell.v) : val;
      } else if (config.db === 'days_in_workshop') {
        row[config.db] = parseInt(val) || null;
      } else {
        row[config.db] = val;
      }
    }

    rows.push(row);
  }

  // Group by section for summary
  const sections: Record<string, number> = {};
  for (const r of rows) {
    const s = String(r.section);
    sections[s] = (sections[s] || 0) + 1;
  }

  console.log('   Sections found:');
  Object.entries(sections).forEach(([s, c]) => console.log(`     ${s}: ${c} rows`));
  console.log(`\n   Total: ${rows.length} rows (${rows.filter(r => r.vehicle_id).length} matched to vehicles)\n`);

  if (DRY_RUN) {
    rows.slice(0, 5).forEach(r => console.log(`   ${r.section} | ${r.vehicle_number} | ${r.cce} | ${r.description}`));
    console.log('\n✅ Dry run done');
    await pool.close();
    return;
  }

  await pool.request().query('DELETE FROM fc_accident_cases');
  console.log('   Cleared existing data');

  const batchSize = 25;
  let inserted = 0;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const columns = Object.keys(batch[0]);
    const values = batch.map(row => {
      return '(' + columns.map(col => {
        const v = row[col];
        if (v === null || v === undefined) return 'NULL';
        if (typeof v === 'number') return String(v);
        return `N'${String(v).replace(/'/g, "''")}'`;
      }).join(', ') + ')';
    }).join(',\n');
    await pool.request().query(`INSERT INTO fc_accident_cases (${columns.join(', ')}) VALUES\n${values}`);
    inserted += batch.length;
  }

  console.log(`   ✅ Inserted: ${inserted} rows`);
  await pool.close();
  console.log('\n✅ Done');
}

main().catch(err => { console.error('❌', err); process.exit(1); });
