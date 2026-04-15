/**
 * Import GBCR Detailing List (31 daily tabs) into fc_detailing_jobs.
 * Usage: npx tsx scripts/import-detailing-list.ts [--dry-run]
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import sql from 'mssql';
import crypto from 'crypto';

const EXCEL_PATH = '/Users/eliyazar/Downloads/GBCR Detailing List Apr 2026.xlsx';
const DRY_RUN = process.argv.includes('--dry-run');
// April 2026
const YEAR = 2026;
const MONTH = 3; // 0-indexed (April = 3)

function cuid(): string {
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(8).toString('hex');
  return `c${ts}${rand}`;
}

function clean(val: unknown): string {
  if (val === undefined || val === null || val === '') return '';
  const s = String(val).trim();
  if (s === '#N/A' || s === '#REF!' || s === '#DIV/0!') return '';
  return s;
}

// Time slot detection from section header rows
const TIME_SLOTS = [
  { pattern: /0930|930/, slot: '0930' },
  { pattern: /1130|1130/, slot: '1130' },
  { pattern: /1330|1330|1400/, slot: '1330' },
  { pattern: /return/i, slot: 'RETURNS' },
];

function detectTimeSlot(val: string): string | null {
  for (const ts of TIME_SLOTS) {
    if (ts.pattern.test(val)) return ts.slot;
  }
  return null;
}

const COLUMN_MAP: Record<number, string> = {
  0: 'sn', 1: 'job_type', 2: 'pitstop_order_id', 3: 'job_pic',
  4: 'username', 5: 'contact_number', 6: 'vehicle_number', 7: 'vehicle_model',
  8: 'replacement_vehicle', 9: 'replacement_vehicle_model', 10: 'back_to_back',
  11: 'company', 12: 'address', 13: 'job_time', 14: 'job_scope',
  15: 'send_to_workshop', 16: 'pick_up_by', 17: 'ret_by', 18: 'remarks',
  19: 'rpl_veh_location', 20: 'user_email', 21: 'detail_id', 22: 'detail_link',
  23: 'job_timing', 24: 'job_creation_date', 25: 'date_of_actual_detail',
};

const dbConfig: sql.config = {
  server: 'GBITR01V.goldbell.com.sg',
  port: 1433,
  database: 'GBCR_Platform',
  user: process.env.DB_USER || 'ReadUser',
  password: process.env.DB_PASSWORD || 'G0ldBell123',
  options: { encrypt: false, trustServerCertificate: true },
};

function parseSheet(wb: XLSX.WorkBook, sheetName: string, dayNum: number): Record<string, unknown>[] {
  const ws = wb.Sheets[sheetName];
  if (!ws) return [];
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');

  // Build date string directly to avoid timezone issues
  const mm = String(MONTH + 1).padStart(2, '0');
  const dd = String(dayNum).padStart(2, '0');
  const dateStr = `${YEAR}-${mm}-${dd}`;

  let currentSlot = '0930'; // default
  let slotOrder = 0;
  const rows: Record<string, unknown>[] = [];

  for (let r = 3; r <= range.e.r; r++) {
    const cellA = ws[XLSX.utils.encode_cell({ r, c: 0 })];
    const aVal = cellA?.v ? String(cellA.v).trim() : '';

    // Check if this is a time slot header
    const detectedSlot = detectTimeSlot(aVal);
    if (detectedSlot) {
      currentSlot = detectedSlot;
      slotOrder = 0;
      continue;
    }

    // Check if row has section markers (AVAILABLE CCR, UNAVAILABLE CCR, BREAKDOWN)
    if (aVal.includes('AVAILABLE') || aVal.includes('BREAKDOWN') || aVal === '') continue;

    // Check if this is a data row (has vehicle number in col G)
    const cellG = ws[XLSX.utils.encode_cell({ r, c: 6 })];
    const vehicleNumber = cellG?.v ? clean(cellG.v) : '';
    if (!vehicleNumber) continue;

    slotOrder++;
    const row: Record<string, unknown> = {
      id: cuid(),
      job_date: dateStr,
      time_slot: currentSlot,
      slot_order: slotOrder,
      status: 'PENDING',
    };

    for (const [colIdx, dbCol] of Object.entries(COLUMN_MAP)) {
      const cell = ws[XLSX.utils.encode_cell({ r, c: parseInt(colIdx) })];
      if (cell?.v !== undefined) {
        let val = clean(cell.v);
        // Handle HYPERLINK formulas in detail_link column
        if (dbCol === 'detail_link' && cell.f && cell.f.includes('HYPERLINK')) {
          const urlMatch = cell.f.match(/"(https?:\/\/[^"]+)"/);
          if (urlMatch) val = urlMatch[1];
        }
        row[dbCol] = val || null;
      } else {
        row[dbCol] = null;
      }
    }

    rows.push(row);
  }

  return rows;
}

async function main() {
  console.log('📥 GBCR Detailing List Import');
  console.log(`   Mode: ${DRY_RUN ? '🔍 DRY RUN' : '💾 LIVE'}\n`);

  const buf = readFileSync(EXCEL_PATH);
  const wb = XLSX.read(buf, { type: 'buffer', cellFormula: true });

  let totalRows = 0;
  const allRows: Record<string, unknown>[] = [];

  // Process day tabs (1-31)
  for (let day = 1; day <= 31; day++) {
    const sheetName = String(day);
    if (!wb.Sheets[sheetName]) continue;
    const rows = parseSheet(wb, sheetName, day);
    console.log(`   Day ${String(day).padStart(2)}: ${rows.length} jobs`);
    totalRows += rows.length;
    allRows.push(...rows);
  }

  console.log(`\n   Total: ${totalRows} jobs across ${allRows.length > 0 ? new Set(allRows.map(r => r.job_date)).size : 0} days\n`);

  if (DRY_RUN) {
    allRows.slice(0, 5).forEach((r) => {
      console.log(`   ${r.job_date} | ${r.time_slot} | ${r.vehicle_number} | ${r.job_pic} | ${String(r.job_scope || '').substring(0, 40)}`);
    });
    console.log('\n✅ Dry run done');
    return;
  }

  const pool = await sql.connect(dbConfig);
  await pool.request().query('DELETE FROM fc_detailing_jobs');
  console.log('   Cleared existing data');

  // Bulk insert
  const batchSize = 50;
  let inserted = 0;
  for (let i = 0; i < allRows.length; i += batchSize) {
    const batch = allRows.slice(i, i + batchSize);
    const columns = Object.keys(batch[0]);
    const values = batch.map((row) =>
      '(' + columns.map((col) => {
        const v = row[col];
        if (v === null || v === undefined) return 'NULL';
        if (typeof v === 'number') return String(v);
        return `N'${String(v).replace(/'/g, "''")}'`;
      }).join(', ') + ')'
    ).join(',\n');

    await pool.request().query(`INSERT INTO fc_detailing_jobs (${columns.join(', ')}) VALUES\n${values}`);
    inserted += batch.length;
  }

  console.log(`   ✅ Inserted: ${inserted} jobs`);
  await pool.close();
  console.log('\n✅ Done');
}

main().catch((err) => { console.error('❌', err); process.exit(1); });
