/**
 * Import CCE Fleet Listing Excel sub-tabs into domain tables.
 *
 * Reads 11 sheets from the Excel, matches vehicle_number to existing
 * vehicles for FK, and bulk inserts into fc_* domain tables.
 *
 * Usage:
 *   npx tsx scripts/import-fleet-domains.ts
 *   npx tsx scripts/import-fleet-domains.ts --dry-run
 *   npx tsx scripts/import-fleet-domains.ts --only lta,accidents
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import sql from 'mssql';
import crypto from 'crypto';

const EXCEL_PATH = '/Users/eliyazar/Downloads/CCE fleet Listing.xlsx';
const DRY_RUN = process.argv.includes('--dry-run');
const ONLY = (() => {
  const idx = process.argv.indexOf('--only');
  return idx > -1 ? process.argv[idx + 1]?.split(',') : null;
})();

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

function excelDateToISO(serial: unknown): string | null {
  if (typeof serial !== 'number' || serial < 1000) return null;
  const epoch = new Date(1899, 11, 30);
  const d = new Date(epoch.getTime() + serial * 86_400_000);
  return d.toISOString();
}

function readSheet(
  wb: XLSX.WorkBook,
  sheetName: string,
  columnMap: Record<string, string>,
  dateColumns?: string[],
): Record<string, string>[] {
  const ws = wb.Sheets[sheetName];
  if (!ws) {
    console.warn(`  ⚠ Sheet "${sheetName}" not found, skipping`);
    return [];
  }
  const raw: Record<string, unknown>[] = XLSX.utils.sheet_to_json(ws, { defval: '' });
  return raw.map((row) => {
    const mapped: Record<string, string> = {};
    for (const [excelKey, value] of Object.entries(row)) {
      if (excelKey.startsWith('__EMPTY')) continue;
      const key = columnMap[excelKey];
      if (!key) continue; // only mapped columns
      if (dateColumns?.includes(excelKey)) {
        mapped[key] = excelDate(value);
      } else {
        mapped[key] = clean(value);
      }
    }
    return mapped;
  }).filter((row) => {
    const firstVal = Object.values(row)[0];
    return firstVal && String(firstVal).trim().length > 0;
  });
}

// ── DB Config ────────────────────────────────────────────────────────
const dbConfig: sql.config = {
  server: 'GBITR01V.goldbell.com.sg',
  port: 1433,
  database: 'GBCR_Platform',
  user: process.env.DB_USER || 'ReadUser',
  password: process.env.DB_PASSWORD || 'G0ldBell123',
  options: { encrypt: false, trustServerCertificate: true },
};

async function getVehicleLookup(pool: sql.ConnectionPool): Promise<Map<string, string>> {
  const result = await pool.request().query('SELECT id, vehicle_number FROM vehicles');
  const map = new Map<string, string>();
  for (const row of result.recordset) {
    map.set(row.vehicle_number.trim().toUpperCase(), row.id);
  }
  console.log(`  📋 Vehicle lookup: ${map.size} vehicles`);
  return map;
}

// ── Table importers ──────────────────────────────────────────────────

interface ImportDef {
  key: string;
  table: string;
  sheetName: string;
  columnMap: Record<string, string>;
  dateColumns?: string[];
  vehicleField: string; // field in mapped row that has vehicle number
  needsVehicleId: boolean; // does the table have a vehicle_id FK?
  buildRow: (row: Record<string, string>, vehicleId: string | null) => Record<string, unknown>;
}

const IMPORTS: ImportDef[] = [
  {
    key: 'lta',
    table: 'fc_lta_inspections',
    sheetName: 'LTA Inspection (07 APR 2026)',
    columnMap: {
      'Vehicle': 'vehicle',
      'Status': 'status',
      'Inspection Opendate': 'openDate',
      'OpenDate-1 Deduction DaysLeft': 'daysLeft',
      'Servicing Due Days left': 'svcDays',
      'CCE': 'cce',
      'Customer': 'customer',
      'Remarks': 'remarks',
      'Model': 'model',
    },
    dateColumns: ['Inspection Opendate'],
    vehicleField: 'vehicle',
    needsVehicleId: true,
    buildRow: (r, vid) => ({
      id: cuid(),
      vehicle_id: vid,
      vehicle_number: r.vehicle,
      status: r.status || null,
      inspection_open_date: null, // stored as string in remarks for now
      days_left: r.daysLeft ? parseInt(r.daysLeft) || null : null,
      svc_days_left: r.svcDays ? parseInt(r.svcDays) || null : null,
      road_tax_expiry: null,
      remarks: [r.openDate, r.remarks].filter(Boolean).join(' | ') || null,
    }),
  },
  {
    key: 'accidents',
    table: 'fc_accident_cases',
    sheetName: 'Accident Backlog',
    columnMap: {
      'SN': 'sn',
      'MX Accident No': 'accidentNo',
      'Order Id': 'orderId',
      'Vehicle Number': 'vehicleNumber',
      'Date of Accident': 'dateOfAccident',
      'Reporting Date': 'reportingDate',
      'CCE': 'cce',
      'Claim Type': 'claimType',
      'Accident Description': 'description',
      'Excess Billed Amount  (Before GST)': 'excessAmount',
      'CX Invoice No': 'cxInvoiceNo',
      'Undertaking Letter/Mutual Settlement': 'undertakingLetter',
      'Repair Remarks (Before GST)': 'repairRemarks',
      'Action to Follow Up / Close Renatl': 'actionFollowUp',
      'Remarks': 'remarks',
      'Workshop': 'workshop',
      'Est Ready Date': 'estReady',
      'Est No of Days': 'estNoDays',
      'Date in WS': 'dateInWs',
      'No. of Days in WS': 'daysInWs',
      'Date Return': 'dateReturn',
      'No of Rpl Vehicke days': 'noRplDays',
      'Reason for long repair days': 'reasonLongRepair',
      'TP Insurance Company': 'tpInsurance',
      'Surveyor Given Day for TP Claim': 'surveyorGivenDay',
      'Towing Claim for TP': 'towingClaimTp',
      'User': 'driverUser',
      'Customer': 'customer',
      'Current Customer': 'currentCustomer',
      'Sale': 'sale',
      'Sale Code': 'saleCode',
      'Next Svc Date': 'nextSvcDate',
      'Servicing Days going to Due': 'servicingDaysToDue',
      'Vehicle Type': 'vehicleType',
      'TM Excess': 'tmExcess',
      'Customer OD Excess': 'customerOdExcess',
      'Customer TP Excess': 'customerTpExcess',
      'MX Status': 'mxStatus',
      'MX Acc Excess Customer': 'mxAccExcessCustomer',
      'MX OD Excess': 'mxOdExcess',
      'MX TP Excess': 'mxTpExcess',
    },
    dateColumns: ['Est Ready Date', 'Date in WS', 'Date Return', 'Next Svc Date'],
    vehicleField: 'vehicleNumber',
    needsVehicleId: true,
    buildRow: (r, vid) => ({
      id: cuid(),
      vehicle_id: vid,
      vehicle_number: r.vehicleNumber,
      sn: r.sn || null,
      mx_accident_no: r.accidentNo || null,
      order_id: r.orderId || null,
      date_of_accident: r.dateOfAccident || null,
      reporting_date: r.reportingDate || null,
      cce: r.cce || null,
      claim_type: r.claimType || null,
      description: r.description || null,
      excess_amount: r.excessAmount || null,
      cx_invoice_no: r.cxInvoiceNo || null,
      undertaking_letter: r.undertakingLetter || null,
      repair_remarks: r.repairRemarks || null,
      action_follow_up: r.actionFollowUp || null,
      remarks: r.remarks || null,
      workshop: r.workshop || null,
      est_no_of_days: r.estNoDays || null,
      date_in_ws_raw: r.dateInWs || null,
      days_in_workshop: r.daysInWs ? parseInt(r.daysInWs) || null : null,
      date_return_raw: r.dateReturn || null,
      no_of_rpl_days: r.noRplDays || null,
      reason_long_repair: r.reasonLongRepair || null,
      tp_insurance: r.tpInsurance || null,
      surveyor_given_day: r.surveyorGivenDay || null,
      towing_claim_tp: r.towingClaimTp || null,
      driver_user: r.driverUser || null,
      customer: r.customer || null,
      current_customer: r.currentCustomer || null,
      sale: r.sale || null,
      sale_code: r.saleCode || null,
      next_svc_date: r.nextSvcDate || null,
      servicing_days_to_due: r.servicingDaysToDue || null,
      vehicle_type: r.vehicleType || null,
      tm_excess: r.tmExcess || null,
      customer_od_excess: r.customerOdExcess || null,
      customer_tp_excess: r.customerTpExcess || null,
      mx_status: r.mxStatus || null,
      mx_acc_excess_customer: r.mxAccExcessCustomer || null,
      mx_od_excess: r.mxOdExcess || null,
      mx_tp_excess: r.mxTpExcess || null,
    }),
  },
  {
    key: 'vep',
    table: 'fc_vep_records',
    sheetName: 'VEP',
    columnMap: {
      'Vehicle Number': 'vehicleNumber',
      'JPJ Status': 'jpjStatus',
      'Need Install': 'needInstall',
      'Status': 'status',
      'Arrange Date': 'arrangeDate',
      'Remarks': 'remarks',
    },
    vehicleField: 'vehicleNumber',
    needsVehicleId: true,
    buildRow: (r, vid) => ({
      id: cuid(),
      vehicle_id: vid,
      vehicle_number: r.vehicleNumber,
      jpj_status: r.jpjStatus || null,
      need_install: r.needInstall || null,
      status: r.status || null,
      arrange_date: r.arrangeDate || null,
      remarks: r.remarks || null,
    }),
  },
  {
    key: 'obu',
    table: 'fc_obu_records',
    sheetName: 'OBU',
    columnMap: {
      'Vehicle': 'vehicle',
      'Model': 'model',
      'OBU Label': 'obuLabel',
      'Install Date': 'installDate',
      'OBU Install By': 'installedBy',
      'Location/ Remarks': 'location',
      'Sort Status': 'sortStatus',
      'Arrange Date': 'arrangeDate',
      'Cash Card Received': 'cashCardReceived',
    },
    dateColumns: ['Install Date'],
    vehicleField: 'vehicle',
    needsVehicleId: true,
    buildRow: (r, vid) => ({
      id: cuid(),
      vehicle_id: vid,
      vehicle_number: r.vehicle,
      obu_label: r.obuLabel || null,
      install_date: r.installDate || null,
      installed_by: r.installedBy || null,
      location: r.location || null,
      sort_status: r.sortStatus || null,
      arrange_date: r.arrangeDate || null,
      cash_card_received: r.cashCardReceived || null,
    }),
  },
  {
    key: 'myvep',
    table: 'fc_malaysia_vep',
    sheetName: 'Malaysia VEP',
    columnMap: {
      'Vehicle No.': 'vehicleNo',
      'Type': 'type',
      'Status': 'status',
      'VEP Status': 'vepStatus',
      'Payment Date': 'paymentDate',
      'Expiry Date': 'expiryDate',
      'Owner Category': 'ownerCategory',
    },
    dateColumns: ['Payment Date', 'Expiry Date'],
    vehicleField: 'vehicleNo',
    needsVehicleId: false, // no vehicle_id FK, only vehicle_number
    buildRow: (r, _vid) => ({
      id: cuid(),
      vehicle_number: r.vehicleNo,
      vehicle_type: r.type || null,
      owner_category: r.ownerCategory || null,
      status: r.status || null,
      vep_status: r.vepStatus || null,
      payment_date: r.paymentDate || null,
      expiry_date: r.expiryDate || null,
    }),
  },
  {
    key: 'keys',
    table: 'fc_vehicle_keys',
    sheetName: 'Vehicle Key',
    columnMap: {
      '£744.00': 'vehicle',
      'Key Issue to Customer Remote Only': 'remoteKey',
      'Customer Manual Key Only': 'manualKey',
      'Digtial Key': 'digitalKey',
      'Customer': 'customer',
      'Status': 'status',
      'Missing Key': 'missingKey',
      'Press Remote': 'pressRemote',
      'Press Manual': 'pressManual',
      'Remarks': 'remarks',
    },
    vehicleField: 'vehicle',
    needsVehicleId: true,
    buildRow: (r, vid) => ({
      id: cuid(),
      vehicle_id: vid,
      vehicle_number: r.vehicle,
      remote_key: r.remoteKey || null,
      manual_key: r.manualKey || null,
      digital_key: r.digitalKey || null,
      press_remote: r.pressRemote || null,
      press_manual: r.pressManual || null,
      missing_key: r.missingKey || null,
      remarks: r.remarks || null,
    }),
  },
  {
    key: 'cartrack',
    table: 'fc_car_track',
    sheetName: 'Car Track',
    columnMap: {
      'GBCR Fleet Check': 'vehicle',
      'Company': 'company',
      'Contract End': 'contractEnd',
      'Contract State': 'contractState',
      'Client Name': 'clientName',
      'Anniversary Date': 'anniversaryDate',
      'Remarks': 'remarks',
    },
    dateColumns: ['Contract End', 'Anniversary Date'],
    vehicleField: 'vehicle',
    needsVehicleId: false, // no vehicle_id FK
    buildRow: (r, _vid) => ({
      id: cuid(),
      vehicle_number: r.vehicle,
      company: r.company || null,
      contract_end: r.contractEnd || null,
      contract_state: r.contractState || null,
      client_name: r.clientName || null,
      anniversary_date: r.anniversaryDate || null,
      remarks: r.remarks || null,
    }),
  },
  {
    key: 'avp',
    table: 'fc_avp_records',
    sheetName: 'AVP',
    columnMap: {
      'VEHICLE NO.': 'vehicle',
      'Customer': 'customer',
      'AVP DUE': 'avpDue',
      'AVP going to Due': 'daysToDue',
      'VETA Install Date': 'vetaInstall',
      'CCE': 'cce',
      'Action': 'action',
      'Remarks': 'remarks',
    },
    dateColumns: ['AVP DUE', 'VETA Install Date'],
    vehicleField: 'vehicle',
    needsVehicleId: true,
    buildRow: (r, vid) => ({
      id: cuid(),
      vehicle_id: vid,
      vehicle_number: r.vehicle,
      customer: r.customer || null,
      avp_due_date: r.avpDue || null,
      days_to_due: r.daysToDue ? parseInt(r.daysToDue) || null : null,
      veta_install_date: r.vetaInstall || null,
      cce: r.cce || null,
      action: r.action || null,
      remarks: r.remarks || null,
    }),
  },
  {
    key: 'recalls',
    table: 'fc_recall_campaigns',
    sheetName: 'Recall Campaign',
    columnMap: {
      'VehicleNo': 'vehicleNo',
      'Model': 'model',
      'Date of Recall': 'recallDate',
      'Vehicle Recall Details': 'details',
      'CCE': 'cce',
      'Appointment Booked': 'appointmentBooked',
      'Remarks 1': 'remarks',
    },
    dateColumns: ['Date of Recall'],
    vehicleField: 'vehicleNo',
    needsVehicleId: true,
    buildRow: (r, vid) => ({
      id: cuid(),
      vehicle_id: vid,
      vehicle_number: r.vehicleNo,
      model: r.model || null,
      recall_date: r.recallDate || null,
      recall_details: r.details || null,
      cce: r.cce || null,
      appointment_booked: r.appointmentBooked || null,
      remarks: r.remarks || null,
    }),
  },
  {
    key: 'cce',
    table: 'fc_cce_assignments',
    sheetName: 'CCE Listing',
    columnMap: {
      'Sales': 'sales',
      'CCE Customer': 'cceCustomer',
      'Back UP CCE': 'backupCce',
      'Towing Vendor': 'towingVendor',
      'Tow Phone Number': 'towPhone',
      'Transport Code': 'transportCode',
      'Conditions': 'conditions',
      'Customer Name': 'customerName',
    },
    vehicleField: 'sales', // no vehicle number, keyed by sales name
    needsVehicleId: false,
    buildRow: (r, _vid) => ({
      id: cuid(),
      sales: r.sales,
      cce_customer: r.cceCustomer || null,
      backup_cce: r.backupCce || null,
      towing_vendor: r.towingVendor || null,
      tow_phone: r.towPhone || null,
      transport_code: r.transportCode || null,
      conditions: r.conditions || null,
      customer_name: r.customerName || null,
    }),
  },
  {
    key: 'fmp',
    table: 'fc_fmp_records',
    sheetName: 'RA FMP',
    columnMap: {
      'VehicleNo': 'vehicleNo',
      'Customer Name': 'customer',
      'Model': 'model',
      'Workshop FMP': 'workshopFmp',
      'Servicing Interval (Months)': 'intervalMonths',
      'Next Servicing Date': 'nextServiceDate',
      'CCE': 'cce',
      'Servicing Cannot Miss': 'cannotMiss',
      'Remarks': 'remarks',
    },
    dateColumns: ['Next Servicing Date'],
    vehicleField: 'vehicleNo',
    needsVehicleId: true,
    buildRow: (r, vid) => ({
      id: cuid(),
      vehicle_id: vid,
      vehicle_number: r.vehicleNo,
      workshop_fmp: r.workshopFmp || null,
      interval_months: r.intervalMonths ? parseInt(r.intervalMonths) || null : null,
      next_service_date: r.nextServiceDate || null,
      cce: r.cce || null,
      cannot_miss: r.cannotMiss || null,
      remarks: r.remarks || null,
    }),
  },
];

// ── Bulk insert helper ───────────────────────────────────────────────
async function bulkInsert(
  pool: sql.ConnectionPool,
  tableName: string,
  rows: Record<string, unknown>[],
): Promise<number> {
  if (rows.length === 0) return 0;
  let inserted = 0;
  // Insert in batches of 100
  const batchSize = 100;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const columns = Object.keys(batch[0]);
    const values = batch.map((row, ri) => {
      return '(' + columns.map((col, ci) => {
        const v = row[col];
        if (v === null || v === undefined) return 'NULL';
        if (typeof v === 'number') return String(v);
        // Escape single quotes
        return `N'${String(v).replace(/'/g, "''")}'`;
      }).join(', ') + ')';
    }).join(',\n');

    const q = `INSERT INTO ${tableName} (${columns.join(', ')}) VALUES\n${values}`;
    await pool.request().query(q);
    inserted += batch.length;
  }
  return inserted;
}

// ── Main ─────────────────────────────────────────────────────────────
async function main() {
  console.log('📥 Fleet Domain Tables Import');
  console.log(`   Excel: ${EXCEL_PATH}`);
  console.log(`   Mode:  ${DRY_RUN ? '🔍 DRY RUN' : '💾 LIVE'}`);
  if (ONLY) console.log(`   Only:  ${ONLY.join(', ')}`);
  console.log('');

  // Read Excel
  const buf = readFileSync(EXCEL_PATH);
  const wb = XLSX.read(buf, { type: 'buffer' });
  console.log(`   Sheets: ${wb.SheetNames.join(', ')}\n`);

  // Connect to DB
  const pool = await sql.connect(dbConfig);
  const vehicleLookup = await getVehicleLookup(pool);

  const results: { table: string; read: number; matched: number; inserted: number; skipped: number }[] = [];

  for (const def of IMPORTS) {
    if (ONLY && !ONLY.includes(def.key)) continue;

    console.log(`\n── ${def.key} → ${def.table} ──`);
    console.log(`   Sheet: "${def.sheetName}"`);

    const rows = readSheet(wb, def.sheetName, def.columnMap, def.dateColumns);
    console.log(`   Read: ${rows.length} rows`);

    if (rows.length === 0) {
      results.push({ table: def.table, read: 0, matched: 0, inserted: 0, skipped: 0 });
      continue;
    }

    // Clear existing data
    if (!DRY_RUN) {
      await pool.request().query(`DELETE FROM ${def.table}`);
      console.log(`   Cleared existing data`);
    }

    // Build insert rows, matching vehicle IDs
    const insertRows: Record<string, unknown>[] = [];
    let skipped = 0;

    for (const row of rows) {
      const vNum = row[def.vehicleField]?.trim().toUpperCase();
      if (!vNum) { skipped++; continue; }

      let vehicleId: string | null = null;
      if (def.needsVehicleId) {
        vehicleId = vehicleLookup.get(vNum) ?? null;
        if (!vehicleId) { skipped++; continue; }
      }

      insertRows.push(def.buildRow(row, vehicleId));
    }

    console.log(`   Matched: ${insertRows.length}, Skipped: ${skipped}`);

    if (!DRY_RUN && insertRows.length > 0) {
      const n = await bulkInsert(pool, def.table, insertRows);
      console.log(`   ✅ Inserted: ${n}`);
      results.push({ table: def.table, read: rows.length, matched: insertRows.length, inserted: n, skipped });
    } else {
      results.push({ table: def.table, read: rows.length, matched: insertRows.length, inserted: 0, skipped });
    }
  }

  // Summary
  console.log('\n\n═══ SUMMARY ═══');
  console.log('Table                    | Read | Matched | Inserted | Skipped');
  console.log('─────────────────────────|──────|─────────|──────────|────────');
  for (const r of results) {
    console.log(
      `${r.table.padEnd(25)}| ${String(r.read).padStart(4)} | ${String(r.matched).padStart(7)} | ${String(r.inserted).padStart(8)} | ${String(r.skipped).padStart(6)}`
    );
  }

  await pool.close();
  console.log('\n✅ Done');
}

main().catch((err) => {
  console.error('❌ Fatal:', err);
  process.exit(1);
});
