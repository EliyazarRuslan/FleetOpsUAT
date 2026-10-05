/**
 * Import "Availability As Of 2024.xlsx" into fc_vehicle_availability.
 *
 * 3 sheets → 3 source_tab buckets (full replace per tab: DELETE by source_tab
 * then INSERT every parsed row):
 *   'Available  ST  TD  Workshop' → AVAILABLE   (~118 rows)
 *   'LOUST'                       → LOUST       (~62 rows after '* Note' skip)
 *   'Long Term '                  → LONG_TERM   (~1397 rows)
 * (Sheet names carry double/trailing spaces — they are exact.)
 * Column layout mirrors src/server/imports/vehicleAvailabilityUploadImport.ts —
 * "Parking" is column B on the Available sheet, column D on LOUST; the
 * fc_vehicle_availability.parking column comes from
 * scripts/add-vehicle-availability-parking-column.ts.
 *
 * Cleaning: rows without a usable plate are skipped; plates trim+uppercase;
 * '#N/A'/'#NA'/'#REF!'/blank → NULL; Excel date serials → ISO yyyy-mm-dd via
 * UTC math (raw:true so dates arrive as serial numbers).
 *
 * Pass --apply to write. Else dry-run (no DB connection) printing per-tab
 * counts + category breakdown.
 * Run: DOTENV_CONFIG_PATH=.env.local tsx -r dotenv/config scripts/import-vehicle-availability-from-sheet.ts [--apply] [path-to-xlsx]
 */
import fs from 'node:fs';
import { readWorkbook, type WorkbookData } from '../src/lib/spreadsheet';
import sql from 'mssql';

const APPLY = process.argv.includes('--apply');
const FILE = process.argv.find((a, i) => i >= 2 && a !== '--apply') ?? '/Users/eliyazar/Downloads/Availability As Of 2024.xlsx';

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/);
  if (!m) throw new Error('Bad DATABASE_URL');
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(paramStr.split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()]; }));
  return { server, port: Number(portStr), database: params.database, user: params.user, password: params.password, options: { encrypt: params.encrypt !== 'false', trustServerCertificate: params.trustServerCertificate === 'true', enableArithAbort: true }, requestTimeout: 300_000 } satisfies sql.config;
}

// ---- coercion -------------------------------------------------------------
const isNA = (v: unknown) => { if (v == null) return true; const s = String(v).trim().toLowerCase(); return s === '' || s === '#n/a' || s === '#na' || s === '#ref!' || s === '#value!' || s === '#div/0!'; };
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

/** Datetime-ish cell: fractional serial keeps HH:mm; whole serial → date only. */
function toDateTimeText(v: unknown): string | null {
  if (isNA(v)) return null;
  if (typeof v === 'number') {
    const iso = serialToISO(Math.floor(v));
    const frac = v - Math.floor(v);
    if (frac > 1e-6) {
      const mins = Math.round(frac * 1440);
      return `${iso} ${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    }
    return iso;
  }
  return String(v).trim();
}

/** Round fractional years to 1dp; keep as text (column is NVARCHAR). */
function toAge(v: unknown): string | null {
  if (isNA(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? String(Math.round(n * 10) / 10) : String(v).trim();
}

// ---- tab specs (column indices are contract-fixed; ignore anything beyond) --
type Coerce = (v: unknown) => string | null;
interface TabSpec {
  sheet: string;
  sourceTab: 'AVAILABLE' | 'LOUST' | 'LONG_TERM';
  plateIdx: number;
  /** Skip data rows matching this predicate (e.g. LOUST '* Note' legend rows). */
  skipRow?: (r: unknown[]) => boolean;
  fields: Record<string, { idx: number; coerce: Coerce }>;
}

const TABS: TabSpec[] = [
  {
    sheet: 'Available  ST  TD  Workshop',
    sourceTab: 'AVAILABLE',
    plateIdx: 3,
    fields: {
      category: { idx: 0, coerce: clean },
      parking: { idx: 1, coerce: clean },
      obu_unit: { idx: 2, coerce: clean },
      make_model: { idx: 4, coerce: clean },
      colour: { idx: 5, coerce: clean },
      ord_date: { idx: 6, coerce: toDateText },
      status: { idx: 7, coerce: clean },
      age_years: { idx: 8, coerce: toAge },
      mileage: { idx: 9, coerce: cleanNum },
      contract_end_date: { idx: 10, coerce: toDateText },
      vep_install: { idx: 11, coerce: toDateText },
      date_out: { idx: 12, coerce: toDateText },
      days_out: { idx: 13, coerce: cleanNum },
      date_ready_to_return: { idx: 14, coerce: toDateText },
      remarks: { idx: 16, coerce: clean },
      cartrack: { idx: 17, coerce: clean },
      car_park_location: { idx: 18, coerce: clean },
      in_car_camera: { idx: 20, coerce: clean },
      ownership: { idx: 21, coerce: clean },
      location: { idx: 23, coerce: clean },
      replacement_info: { idx: 24, coerce: clean },
      le: { idx: 25, coerce: clean },
      customer: { idx: 26, coerce: clean },
      reservation_date: { idx: 27, coerce: toDateText },
      test_drive_datetime: { idx: 28, coerce: toDateTimeText },
      roll_out_date: { idx: 29, coerce: toDateText },
      rental_period_st: { idx: 30, coerce: clean },
      rental_period_lt: { idx: 31, coerce: clean },
    },
  },
  {
    sheet: 'LOUST',
    sourceTab: 'LOUST',
    plateIdx: 2,
    skipRow: (r) => /^\*/.test(clean(r[0]) ?? ''),
    fields: {
      category: { idx: 0, coerce: clean },
      obu_unit: { idx: 1, coerce: clean },
      parking: { idx: 3, coerce: clean },
      make_model: { idx: 4, coerce: clean },
      colour: { idx: 5, coerce: clean },
      ord_date: { idx: 6, coerce: toDateText },
      status: { idx: 7, coerce: clean },
      vep_install: { idx: 8, coerce: toDateText },
      contract_end_date: { idx: 9, coerce: toDateText },
      date_out: { idx: 10, coerce: toDateText },
      days_out: { idx: 11, coerce: cleanNum },
      date_ready_to_return: { idx: 12, coerce: toDateText },
      remarks: { idx: 14, coerce: clean },
    },
  },
  {
    sheet: 'Long Term ',
    sourceTab: 'LONG_TERM',
    plateIdx: 1,
    fields: {
      obu_unit: { idx: 0, coerce: clean },
      make_model: { idx: 2, coerce: clean },
      colour: { idx: 3, coerce: clean },
      ord_date: { idx: 4, coerce: toDateText },
      status: { idx: 5, coerce: clean },
      date_out: { idx: 6, coerce: toDateText },
      company: { idx: 7, coerce: clean },
      sales: { idx: 8, coerce: clean },
      contract_end_date: { idx: 9, coerce: toDateText },
    },
  },
];

// Every insertable data column (besides source_tab/vehicle_no); tabs without a
// mapping for a column insert NULL. Sizes mirror the fc_vehicle_availability DDL.
const COL_SIZE: Record<string, number> = {
  category: 60, parking: 60, obu_unit: 50, make_model: 255, colour: 50, ord_date: 20,
  status: 60, age_years: 20, mileage: 120, contract_end_date: 20, vep_install: 60,
  date_out: 20, days_out: 20, date_ready_to_return: 30, remarks: sql.MAX,
  cartrack: 60, car_park_location: 120, in_car_camera: 60, ownership: 120,
  location: 120, replacement_info: 400, le: 60, customer: 255,
  reservation_date: 40, test_drive_datetime: 60, roll_out_date: 40,
  rental_period_st: 120, rental_period_lt: 120, company: 255, sales: 100,
};
const DATA_COLS = Object.keys(COL_SIZE);

interface ParsedRow { plate: string; values: Record<string, string | null> }

function parseTab(wb: WorkbookData, spec: TabSpec): { rows: ParsedRow[]; skipped: number } {
  const ws = wb.sheets.get(spec.sheet);
  if (!ws) throw new Error(`Sheet not found: "${spec.sheet}" (found: ${wb.sheetNames.map((n) => `"${n}"`).join(', ')})`);
  const raw: unknown[][] = ws.rows;

  const rows: ParsedRow[] = [];
  let skipped = 0;
  for (const r of raw.slice(1)) { // index 0 = header row
    const plate = clean(r?.[spec.plateIdx])?.toUpperCase() ?? null;
    if (!plate || (spec.skipRow && spec.skipRow(r))) { skipped++; continue; }
    const values: Record<string, string | null> = {};
    for (const [db, f] of Object.entries(spec.fields)) values[db] = f.coerce(r[f.idx]);
    rows.push({ plate, values });
  }
  return { rows, skipped };
}

function categoryBreakdown(rows: ParsedRow[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const key = r.values.category ?? '(none)';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

async function run() {
  const wb = await readWorkbook(fs.readFileSync(FILE), { dates: 'serial' });
  const parsed = TABS.map((spec) => ({ spec, ...parseTab(wb, spec) }));

  for (const p of parsed) {
    console.log(`\n[${p.spec.sourceTab}] "${p.spec.sheet}": ${p.rows.length} rows (skipped ${p.skipped})`);
    for (const [cat, n] of categoryBreakdown(p.rows)) console.log(`  ${cat}: ${n}`);
  }

  if (!APPLY) { console.log('\nDRY RUN — no DB writes. Re-run with --apply.'); return; }

  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));
  const insertSql = `
    INSERT INTO fc_vehicle_availability (source_tab, vehicle_no, ${DATA_COLS.join(', ')})
    VALUES (@source_tab, @vehicle_no, ${DATA_COLS.map((c) => `@${c}`).join(', ')})
  `;

  for (const p of parsed) {
    await pool.request().input('t', sql.NVarChar(20), p.spec.sourceTab)
      .query(`DELETE FROM fc_vehicle_availability WHERE source_tab = @t`);

    let inserted = 0;
    const failures: string[] = [];
    for (const row of p.rows) {
      try {
        const req = pool.request();
        req.input('source_tab', sql.NVarChar(20), p.spec.sourceTab);
        req.input('vehicle_no', sql.NVarChar(20), row.plate.slice(0, 20));
        for (const c of DATA_COLS) {
          const size = COL_SIZE[c];
          const raw = row.values[c];
          const v = raw == null || raw === '' ? null : size < 0 ? raw : raw.slice(0, size);
          req.input(c, sql.NVarChar(size), v);
        }
        await req.query(insertSql);
        inserted++;
      } catch (err) {
        failures.push(`${row.plate}: ${err instanceof Error ? err.message : String(err)}`);
      }
      if ((inserted + failures.length) % 200 === 0) console.log(`  [${p.spec.sourceTab}] processed ${inserted + failures.length}/${p.rows.length}`);
    }

    console.log(`[apply] ${p.spec.sourceTab}: replaced with ${inserted} rows.`);
    if (failures.length) { console.log(`FAILED ${failures.length} rows:`); failures.forEach((f) => console.log('  ' + f)); }
  }

  await pool.close();
}

run().catch((e) => { console.error('import failed:', e); process.exit(1); });
