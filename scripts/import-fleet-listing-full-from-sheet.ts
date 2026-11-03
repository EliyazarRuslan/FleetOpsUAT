/**
 * Full fleet replace from "CCE fleet Listing.xlsx" → "Fleet Listing" sheet
 * into fc_fleet_listing:
 *   - UPSERT every sheet row (matched by plate = id = vehicle_no, case-insensitive)
 *   - DELETE fc_fleet_listing rows whose plate is not in the sheet
 *   - Keys-revamp columns (keys_total/keys_handed/date_pass_key/date_return_key/
 *     key_remarks/keys_missing) are NOT touched on update — they are app-managed.
 *
 * All 56 sheet columns are mapped by header name (not letter) so column moves
 * in the workbook don't silently corrupt the import. Dates land as ISO
 * yyyy-mm-dd text (matches existing rows); '#N/A' / blanks land as NULL.
 *
 * Pass --apply to write. Else dry-run.
 * Run: DOTENV_CONFIG_PATH=.env.local tsx -r dotenv/config scripts/import-fleet-listing-full-from-sheet.ts [--apply]
 */
import fs from 'node:fs';
import { readWorkbook, type WorkbookData } from '../src/lib/spreadsheet';
import { cleanCellText } from '../src/lib/spreadsheetErrors';
import sql from 'mssql';

const APPLY = process.argv.includes('--apply');
const FILE = '/Users/eliyazar/Downloads/CCE fleet Listing.xlsx';
const SHEET = 'Fleet Listing';
// Separate sheet carrying recall_campaign / date_of_recall (populated after the main upsert).
const SHEET_RECALL = 'Recall Campaign';

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/)!;
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(paramStr.split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()]; }));
  return { server, port: Number(portStr), database: params.database, user: params.user, password: params.password, options: { encrypt: params.encrypt !== 'false', trustServerCertificate: params.trustServerCertificate === 'true', enableArithAbort: true }, requestTimeout: 300_000 } as sql.config;
}

// ---- coercion -------------------------------------------------------------
// Blank, any spreadsheet error literal (#N/A, #REF!, #NAME?, …) or a plain
// "N/A" (this workbook's own placeholder) all land as NULL.
const isNA = (v: unknown) => cleanCellText(v) === null || String(v).trim().toLowerCase() === 'n/a';

// Excel owner token (lowercased, suffix stripped) → canonical CCE code in
// fc_cce_users. Mirrors scripts/update-cce-from-sheet.ts so full re-imports
// keep CCE/Backup canonical instead of raw sheet tokens like "Alice-CM".
const CCE_ALIAS: Record<string, string> = {
  rick: 'RICKTENGLJ',
  effendy: 'EFFENDY',
  suhaimi: 'MDSUHAIMI',
  kevin: 'KEVINKWEKSS',
  alice: 'ALICEHUNGYN',
  sam: 'SAMKWOKKM',
  'sam kwok': 'SAMKWOKKM',
  yeeseng: 'ANGYEESENG',
  'ang yee seng': 'ANGYEESENG',
};

/** "Rick-EY" → RICKTENGLJ; unknown tokens → null (reported, not guessed). */
const toCceCode = (v: unknown): string | null => {
  if (isNA(v)) return null;
  const tok = String(v).split('-')[0].trim().toLowerCase().replace(/\s+/g, ' ');
  return CCE_ALIAS[tok] ?? null;
};
const clean = (v: unknown) => (isNA(v) ? null : String(v).trim());
const cleanNum = (v: unknown) => (isNA(v) ? null : String(v).replace(/,/g, '').trim());

/** Excel date serial → "yyyy-mm-dd" (serial 25569 = 1970-01-01, UTC math → no TZ drift). */
function serialToISO(serial: number): string {
  const d = new Date(Math.round((serial - 25569) * 86_400_000));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** Date-ish cell: numeric serial → ISO; text stays text (some cells hold remarks). */
function toDateText(v: unknown): string | null {
  if (isNA(v)) return null;
  if (typeof v === 'number') return serialToISO(v);
  return String(v).trim();
}

/** Round fractional years to 1dp; keep as text (column is NVarChar). */
function toAge(v: unknown): string | null {
  if (isNA(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? String(Math.round(n * 10) / 10) : String(v).trim();
}

function toYesNo(v: unknown): string | null {
  const s = clean(v);
  if (!s) return null;
  if (/^y(es)?$/i.test(s)) return 'Yes';
  if (/^no?$/i.test(s)) return 'No';
  return s;
}

// ---- sheet column → db column map (by header text) ------------------------
type Coerce = (v: unknown) => string | null;
const MAP: Array<{ header: string; db: string; coerce: Coerce }> = [
  { header: 'Customer Name', db: 'customer_name', coerce: clean },
  { header: 'Model', db: 'model', coerce: clean },
  { header: 'CCE Customer', db: 'cce_customer', coerce: toCceCode },
  { header: 'Back Up CCE', db: 'backup_cce', coerce: toCceCode },
  { header: 'Salesman', db: 'salesman', coerce: clean },
  { header: 'Workshop', db: 'workshop', coerce: clean },
  { header: 'Accident To', db: 'accident_to', coerce: clean },
  { header: 'Towing Vendor', db: 'towing_vendor', coerce: clean },
  { header: 'Tow Phone', db: 'tow_phone', coerce: clean },
  { header: 'Vehicle Type', db: 'vehicle_type', coerce: clean },
  { header: 'RegDate', db: 'reg_date', coerce: toDateText },
  { header: 'Contract End Date', db: 'contract_end_date', coerce: toDateText },
  { header: 'AVP Due Date', db: 'avp_due_date', coerce: toDateText },
  { header: 'LTA Inspection Open Date', db: 'lta_open_date', coerce: toDateText },
  { header: 'LTA Inspection Due Date', db: 'lta_due_date', coerce: toDateText },
  { header: 'Servicing Interval (Months)', db: 'servicing_interval_months', coerce: cleanNum },
  { header: 'Servicing Interval (KM)', db: 'servicing_interval_km', coerce: cleanNum },
  { header: 'AVP Inspection Days going to Due', db: 'avp_days_to_due', coerce: cleanNum },
  { header: 'LTA Inspection Days going to Due', db: 'lta_days_to_due', coerce: cleanNum },
  { header: 'LTA Arranged', db: 'lta_arranged', coerce: toDateText },
  { header: 'Servicing Days going to Due', db: 'servicing_days_to_due', coerce: cleanNum },
  // Normalize casing to the app's canonical levels (badge + dashboard match exact strings)
  { header: 'Servicing Over Due', db: 'servicing_overdue', coerce: (v) => clean(v)?.replace(/^3\.Servicing due$/i, '3.Servicing Due') ?? null },
  { header: 'Servicing\nCannot Miss', db: 'servicing_cannot_miss', coerce: clean },
  { header: 'DPS FMP', db: 'dps_fmp', coerce: clean },
  { header: 'No Repl/C&D/Termination clause', db: 'no_repl_clause', coerce: clean },
  { header: 'Last Servicing Date', db: 'last_servicing_date', coerce: toDateText },
  { header: 'Last Servicing Mileage', db: 'last_servicing_mileage', coerce: cleanNum },
  { header: 'Next Servicing  Date', db: 'next_servicing_date', coerce: toDateText },
  { header: 'Next Servicing Mileage', db: 'next_servicing_mileage', coerce: cleanNum },
  { header: 'Servicing App Booked', db: 'servicing_app_booked', coerce: toDateText },
  { header: 'Vehicle Recall', db: 'vehicle_recall', coerce: clean },
  { header: 'VEP Install', db: 'vep_install', coerce: toDateText },
  { header: 'PIC Contract\n(Ops Remarks)', db: 'pic_contract', coerce: clean },
  { header: 'COE End', db: 'coe_end', coerce: toDateText },
  { header: 'Accident Repair', db: 'accident_repair', coerce: clean },
  { header: 'With Car Track GPS', db: 'with_car_track', coerce: toYesNo },
  { header: 'Vehicle Warranty Remarks', db: 'warranty_remarks', coerce: clean },
  { header: 'Remarks 1', db: 'remarks_1', coerce: clean },
  { header: 'Remarks 2', db: 'remarks_2', coerce: clean },
  { header: 'User Remarks', db: 'user_remarks', coerce: clean },
  { header: 'Key Issue to Customer Remote Only', db: 'key_remote', coerce: clean },
  { header: 'Customer Manual Key Only', db: 'key_manual', coerce: clean },
  { header: 'Key Press Remote Only', db: 'key_press_remote', coerce: cleanNum },
  { header: 'Key Press Manual Key Only', db: 'key_press_manual', coerce: cleanNum },
  { header: 'OBU Install By', db: 'obu_install_by', coerce: clean },
  { header: 'Servicing Due Month', db: 'servicing_due_month', coerce: clean },
  { header: 'Servicing Due Year', db: 'servicing_due_year', coerce: cleanNum },
  { header: 'WorkWeek', db: 'work_week', coerce: cleanNum },
  { header: 'Type of Vehicle', db: 'type_of_vehicle', coerce: clean },
  { header: 'Age of Vehicle', db: 'age_of_vehicle', coerce: toAge },
  { header: 'Transport Charges', db: 'transport_charges', coerce: cleanNum },
  { header: 'Reg Year', db: 'reg_year', coerce: cleanNum },
  { header: 'Contract Start Date', db: 'contract_start_date', coerce: toDateText },
  { header: 'OBU Number', db: 'obu_number', coerce: cleanNum },
  { header: 'Fuel Type', db: 'fuel_type', coerce: clean },
];

// ---- recall campaign sync -------------------------------------------------
/**
 * Read the "Recall Campaign" sheet → plate → { date_of_recall, recall_campaign }.
 * VehicleNo normalized uppercase/trim; dates coerced like the main sheet; blanks/#N/A → null.
 * First occurrence wins on duplicate plates.
 */
function readRecallMap(wb: WorkbookData): Map<string, { date_of_recall: string | null; recall_campaign: string | null }> {
  const rows: unknown[][] = wb.sheets.get(SHEET_RECALL)?.rows ?? [];
  const headers = (rows[0] as unknown[]).map((h) => String(h ?? '').trim());
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const colIdx = new Map(headers.map((h, i) => [norm(h), i]));
  const idxPlate = colIdx.get(norm('VehicleNo'));
  const idxDate = colIdx.get(norm('Date of Recall'));
  const idxDetail = colIdx.get(norm('Vehicle Recall Details'));
  if (idxPlate == null || idxDate == null || idxDetail == null) {
    throw new Error(`Recall sheet missing a header (VehicleNo/Date of Recall/Vehicle Recall Details)`);
  }
  const map = new Map<string, { date_of_recall: string | null; recall_campaign: string | null }>();
  for (const r of rows.slice(1)) {
    const plate = String(r?.[idxPlate] ?? '').trim().toUpperCase();
    if (!plate || map.has(plate)) continue;
    if (!/^[A-Z0-9-]+$/.test(plate)) continue;
    map.set(plate, { date_of_recall: toDateText(r[idxDate]), recall_campaign: clean(r[idxDetail]) });
  }
  return map;
}

/**
 * Push recall columns onto fc_fleet_listing. Matched plates get their values;
 * every other row is cleared to NULL so stale recalls don't linger. `seen` is the
 * set of live plates (= DB rows after the main upsert/delete). Dry-run only reports.
 */
async function syncRecall(pool: sql.ConnectionPool, wb: WorkbookData, seen: Set<string>) {
  const recall = readRecallMap(wb);
  const matched = [...recall.keys()].filter((p) => seen.has(p));
  const unmatched = [...recall.keys()].filter((p) => !seen.has(p));
  console.log(`\nrecall: sheet plates ${recall.size} | matched to fleet ${matched.length} | unmatched (skipped) ${unmatched.length}`);
  if (unmatched.length) console.log('unmatched recall plates:', unmatched.join(', '));

  if (!APPLY) return;

  await pool.request().query(`UPDATE fc_fleet_listing SET recall_campaign = NULL, date_of_recall = NULL`);
  let updated = 0;
  for (const plate of matched) {
    const v = recall.get(plate)!;
    await pool.request()
      .input('plate', sql.NVarChar(100), plate)
      .input('recall_campaign', sql.NVarChar(sql.MAX), v.recall_campaign)
      .input('date_of_recall', sql.NVarChar(50), v.date_of_recall)
      .query(`UPDATE fc_fleet_listing SET recall_campaign=@recall_campaign, date_of_recall=@date_of_recall WHERE id=@plate`);
    updated++;
  }
  console.log(`[apply] recall columns set on ${updated} rows, cleared on the rest.`);
}

async function run() {
  const wb = await readWorkbook(fs.readFileSync(FILE), { dates: 'serial' });
  const rows: unknown[][] = wb.sheets.get(SHEET)?.rows ?? [];
  const headers = (rows[0] as unknown[]).map((h) => String(h ?? '').trim());
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const colIdx = new Map(headers.map((h, i) => [norm(h), i]));

  const fields = MAP.map((m) => {
    const idx = colIdx.get(norm(m.header));
    if (idx == null) throw new Error(`Sheet header not found: "${m.header}"`);
    return { ...m, idx };
  });

  const seen = new Set<string>();
  const data: Array<{ plate: string; values: Record<string, string | null> }> = [];
  for (const r of rows.slice(1)) {
    const plate = String(r?.[0] ?? '').trim().toUpperCase();
    if (!plate || seen.has(plate)) continue;
    // Skip section-divider rows like "NEW CARS" — real plates have no spaces.
    if (!/^[A-Z0-9-]+$/.test(plate)) { console.log(`skipping non-plate row: "${plate}"`); continue; }
    seen.add(plate);
    const values: Record<string, string | null> = {};
    for (const f of fields) values[f.db] = f.coerce(r[f.idx]);
    data.push({ plate, values });
  }

  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));
  const existing = new Set(
    (await pool.request().query(`SELECT id FROM fc_fleet_listing`)).recordset
      .map((r: { id: string }) => String(r.id).trim().toUpperCase()),
  );

  const inserts = data.filter((d) => !existing.has(d.plate));
  const updates = data.filter((d) => existing.has(d.plate));
  const stale = [...existing].filter((p) => !seen.has(p));

  console.log(`sheet rows ${data.length} | db rows ${existing.size}`);
  console.log(`plan: update ${updates.length} | insert ${inserts.length} | delete stale ${stale.length}`);
  if (inserts.length) console.log('new plates:', inserts.map((d) => d.plate).join(', '));
  if (stale.length) console.log('stale plates (will delete):', stale.join(', '));

  if (!APPLY) { await syncRecall(pool, wb, seen); console.log('\nDRY RUN — re-run with --apply.'); await pool.close(); return; }

  const dbCols = MAP.map((m) => m.db);
  const setClause = dbCols.map((c) => `${c}=@${c}`).join(', ');
  const insertCols = ['id', 'vehicle_no', ...dbCols, 'created_at', 'updated_at'].join(', ');
  const insertVals = ['@plate', '@plate', ...dbCols.map((c) => `@${c}`), 'GETDATE()', 'GETDATE()'].join(', ');

  let upserted = 0;
  const failures: string[] = [];
  for (const d of data) {
    try {
      const req = pool.request().input('plate', sql.NVarChar(100), d.plate);
      for (const c of dbCols) req.input(c, sql.NVarChar(sql.MAX), d.values[c]);
      await req.query(`
        IF EXISTS (SELECT 1 FROM fc_fleet_listing WHERE id = @plate)
          UPDATE fc_fleet_listing SET vehicle_no=@plate, ${setClause}, updated_at=GETDATE() WHERE id = @plate;
        ELSE
          INSERT INTO fc_fleet_listing (${insertCols}) VALUES (${insertVals});
      `);
      upserted++;
    } catch (err) {
      failures.push(`${d.plate}: ${err instanceof Error ? err.message : String(err)}`);
    }
    if ((upserted + failures.length) % 200 === 0) console.log(`  processed ${upserted + failures.length}/${data.length}`);
  }

  let deleted = 0;
  for (const p of stale) {
    await pool.request().input('plate', sql.NVarChar(100), p)
      .query(`DELETE FROM fc_fleet_listing WHERE id = @plate`);
    deleted++;
  }

  console.log(`\n[apply] upserted ${upserted} (planned update ${updates.length}, insert ${inserts.length}) | deleted ${deleted} stale rows.`);
  if (failures.length) { console.log(`FAILED ${failures.length} rows:`); failures.forEach((f) => console.log('  ' + f)); }

  await syncRecall(pool, wb, seen);
  await pool.close();
}

run().catch((e) => { console.error(e); process.exit(1); });
