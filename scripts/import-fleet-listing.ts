/**
 * Import Fleet Listing sheet from CCE Fleet Listing Excel into fc_fleet_listing.
 * Usage: npx tsx scripts/import-fleet-listing.ts [--dry-run]
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import sql from 'mssql';
import crypto from 'crypto';

const EXCEL_PATH = '/Users/eliyazar/Downloads/CCE fleet Listing.xlsx';
const DRY_RUN = process.argv.includes('--dry-run');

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

function excelDate(serial: unknown): string {
  if (typeof serial !== 'number' || serial < 1000) return String(serial ?? '');
  const epoch = new Date(1899, 11, 30);
  const d = new Date(epoch.getTime() + serial * 86_400_000);
  return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Column mapping: Excel header → DB column
const COLUMN_MAP: Record<string, { db: string; isDate?: boolean }> = {
  'VehicleNo': { db: 'vehicle_no' },
  'Customer Name': { db: 'customer_name' },
  'Model': { db: 'model' },
  'CCE Customer': { db: 'cce_customer' },
  'Back Up CCE': { db: 'backup_cce' },
  'Salesman': { db: 'salesman' },
  'Workshop': { db: 'workshop' },
  'Accident To': { db: 'accident_to' },
  'Towing Vendor': { db: 'towing_vendor' },
  'Tow Phone': { db: 'tow_phone' },
  'Vehicle Type': { db: 'vehicle_type' },
  'RegDate': { db: 'reg_date', isDate: true },
  'Contract End Date': { db: 'contract_end_date', isDate: true },
  'AVP Due Date': { db: 'avp_due_date', isDate: true },
  'LTA Inspection Open Date': { db: 'lta_open_date', isDate: true },
  'LTA Inspection Due Date': { db: 'lta_due_date', isDate: true },
  'Servicing Interval (Months)': { db: 'servicing_interval_months' },
  'Servicing Interval (KM)': { db: 'servicing_interval_km' },
  'AVP Inspection Days going to Due': { db: 'avp_days_to_due' },
  'LTA Inspection Days going to Due': { db: 'lta_days_to_due' },
  'LTA Arranged': { db: 'lta_arranged' },
  'Servicing Days going to Due': { db: 'servicing_days_to_due' },
  'Servicing Over Due': { db: 'servicing_overdue' },
  'Servicing\nCannot Miss': { db: 'servicing_cannot_miss' },
  'DPS FMP': { db: 'dps_fmp' },
  'No Repl/C&D/Termination clause': { db: 'no_repl_clause' },
  'Last Servicing Date': { db: 'last_servicing_date', isDate: true },
  'Last Servicing Mileage': { db: 'last_servicing_mileage' },
  'Next Servicing  Date': { db: 'next_servicing_date', isDate: true },
  'Next Servicing Mileage': { db: 'next_servicing_mileage' },
  'Servicing App Booked        ': { db: 'servicing_app_booked', isDate: true },
  'Vehicle Recall': { db: 'vehicle_recall' },
  'VEP Install': { db: 'vep_install' },
  'PIC Contract\n(Ops Remarks)': { db: 'pic_contract' },
  'COE End': { db: 'coe_end', isDate: true },
  'Accident Repair': { db: 'accident_repair' },
  'With Car Track GPS': { db: 'with_car_track' },
  'Vehicle Warranty Remarks': { db: 'warranty_remarks' },
  'Remarks 1': { db: 'remarks_1' },
  'Remarks 2': { db: 'remarks_2' },
  'User Remarks': { db: 'user_remarks' },
  'Key Issue to Customer Remote Only': { db: 'key_remote' },
  'Customer Manual Key Only': { db: 'key_manual' },
  'Key Press Remote Only': { db: 'key_press_remote' },
  'Key Press Manual Key Only': { db: 'key_press_manual' },
  'OBU Install By': { db: 'obu_install_by' },
  'Servicing Due Month': { db: 'servicing_due_month' },
  'Servicing Due Year': { db: 'servicing_due_year' },
  'WorkWeek': { db: 'work_week' },
  'Type of Vehicle': { db: 'type_of_vehicle' },
  'Age of Vehicle': { db: 'age_of_vehicle' },
  'Transport Charges': { db: 'transport_charges' },
  'Reg Year': { db: 'reg_year' },
  'Contract Start Date': { db: 'contract_start_date', isDate: true },
};

const dbConfig: sql.config = {
  server: 'GBITR01V.goldbell.com.sg',
  port: 1433,
  database: 'GBCR_Platform',
  user: process.env.DB_USER || 'ReadUser',
  password: process.env.DB_PASSWORD || 'G0ldBell123',
  options: { encrypt: false, trustServerCertificate: true },
};

async function main() {
  console.log('📥 Fleet Listing Import');
  console.log(`   Mode: ${DRY_RUN ? '🔍 DRY RUN' : '💾 LIVE'}\n`);

  const buf = readFileSync(EXCEL_PATH);
  const wb = XLSX.read(buf, { type: 'buffer' });
  const ws = wb.Sheets['Fleet Listing'];
  if (!ws) throw new Error('Sheet "Fleet Listing" not found');

  const raw: Record<string, unknown>[] = XLSX.utils.sheet_to_json(ws, { defval: '' });
  console.log(`   Read: ${raw.length} rows`);

  // Build insert rows
  const rows: Record<string, unknown>[] = [];
  for (const rawRow of raw) {
    const vno = clean(rawRow['VehicleNo']);
    if (!vno) continue;

    const row: Record<string, unknown> = { id: cuid() };
    for (const [excelKey, config] of Object.entries(COLUMN_MAP)) {
      const val = rawRow[excelKey];
      const cleaned = clean(val);
      if (!cleaned) { row[config.db] = null; continue; }
      if (config.isDate) {
        row[config.db] = excelDate(val) || cleaned;
      } else {
        row[config.db] = cleaned;
      }
    }
    rows.push(row);
  }

  console.log(`   Mapped: ${rows.length} rows\n`);

  if (DRY_RUN) {
    console.log('   Sample:', JSON.stringify(rows[0], null, 2).substring(0, 500));
    console.log('\n✅ Dry run done');
    return;
  }

  const pool = await sql.connect(dbConfig);
  await pool.request().query('DELETE FROM fc_fleet_listing');
  console.log('   Cleared existing data');

  // Bulk insert in batches of 50
  const batchSize = 50;
  let inserted = 0;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const columns = Object.keys(batch[0]);
    const values = batch.map((r) =>
      '(' + columns.map((col) => {
        const v = r[col];
        if (v === null || v === undefined) return 'NULL';
        if (typeof v === 'number') return String(v);
        return `N'${String(v).replace(/'/g, "''")}'`;
      }).join(', ') + ')'
    ).join(',\n');

    await pool.request().query(`INSERT INTO fc_fleet_listing (${columns.join(', ')}) VALUES\n${values}`);
    inserted += batch.length;
    if (inserted % 500 === 0) console.log(`   ... ${inserted}`);
  }

  console.log(`   ✅ Inserted: ${inserted}`);
  await pool.close();
  console.log('✅ Done');
}

main().catch((err) => { console.error('❌', err); process.exit(1); });
