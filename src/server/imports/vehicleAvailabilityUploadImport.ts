/**
 * Vehicle Availability workbook importer (Data Load → Vehicle Availability).
 *
 * Fixed-contract parser for the ops workbook ("Availability As Of 2024.xlsx"):
 * 3 sheets → 3 source_tab buckets, FULL REPLACE per tab (DELETE by source_tab,
 * then INSERT every parsed row) — same semantics as
 * scripts/import-vehicle-availability-from-sheet.ts, which this mirrors.
 *
 *   'Available  ST  TD  Workshop' → AVAILABLE
 *   'LOUST'                       → LOUST
 *   'Long Term '                  → LONG_TERM
 * (Sheet names carry double/trailing spaces — they are exact.)
 *
 * Columns are found by their header text (see the tab specs), so the ops sheet
 * may reorder them. "Parking" (car-park level, e.g. "TPY Lv3" / "R" / "S") →
 * fc_vehicle_availability.parking.
 * Until scripts/add-vehicle-availability-parking-column.ts has run, commit
 * still succeeds but skips the column and reports a warning.
 *
 * Stateless: preview and commit both re-parse the uploaded buffer.
 */

import { readWorkbook } from '@/lib/spreadsheet';
import { getPool, sql } from '@/lib/db';
import type { FixedUploadPreview, FixedUploadCommitResult } from './fixedUploadTypes';

// ---- coercion (mirrors the seeding script) ---------------------------------
const isNA = (v: unknown) => {
  if (v == null) return true;
  const s = String(v).trim().toLowerCase();
  return s === '' || s === '#n/a' || s === '#na' || s === '#ref!' || s === '#value!' || s === '#div/0!';
};
const clean = (v: unknown) => (isNA(v) ? null : String(v).trim());
const cleanNum = (v: unknown) => (isNA(v) ? null : String(v).replace(/,/g, '').trim());

/** Excel date serial → "yyyy-mm-dd" (serial 25569 = 1970-01-01, UTC math → no TZ drift). */
function serialToISO(serial: number): string {
  const d = new Date(Math.round((serial - 25569) * 86_400_000));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function toDateText(v: unknown): string | null {
  if (isNA(v)) return null;
  if (typeof v === 'number') return serialToISO(v);
  return String(v).trim();
}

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

function toAge(v: unknown): string | null {
  if (isNA(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? String(Math.round(n * 10) / 10) : String(v).trim();
}

// ---- tab specs (columns found by header name) ------------------------------
// The ops workbook keeps moving columns (Parking moved from D to B on the
// Available tab, then on LOUST — field report 2026-11-30), so each field is
// found by its header text, not its position. Only the category column has no
// header and stays the first column. Only the Vehicle No. column is required;
// a field whose column the sheet no longer has loads blank (each tab is a
// full replace) and the preview lists it, so nothing loads from a wrong column.

/** How a header cell is recognised; `label` is what the error names. */
interface Header { label: string; match: (normalized: string) => boolean }
const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const eq = (label: string, ...names: string[]): Header => ({ label, match: (h) => names.includes(h) });
const starts = (label: string, ...prefixes: string[]): Header => ({ label, match: (h) => prefixes.some((p) => h.startsWith(p)) });
const has = (label: string, part: string): Header => ({ label, match: (h) => h.includes(part) });

/** The category column has no header: it is always the first column. */
const FIRST_COLUMN = 'first-column' as const;

type Coerce = (v: unknown) => string | null;
interface FieldSpec {
  header: Header | typeof FIRST_COLUMN;
  coerce: Coerce;
  /** A second, optional column whose text is appended (" / "), e.g. Remarks 2 + Remarks 1. */
  join?: Header;
}
interface TabSpec {
  sheet: string;
  sourceTab: 'AVAILABLE' | 'LOUST' | 'LONG_TERM' | 'CLOSE_RENTAL';
  plate: Header;
  skipRow?: (r: unknown[], category: string | null) => boolean;
  fields: Record<string, FieldSpec>;
}

const H = {
  parking: eq('Parking', 'parking'),
  obu: starts('OBU Unit', 'obu'),
  vehicle: starts('Vehicle No.', 'vehicle'),
  make: starts('Make & Model', 'make'),
  colour: eq('Colour', 'colour', 'color'),
  ord: eq('ORD', 'ord'),
  status: eq('Status', 'status'),
  vep: starts('VEP Install', 'vep'),
  contractEnd: starts('Contract End date', 'contract end'),
  dateOut: eq('Date Out', 'date out'),
  daysOut: has('No of Days Out', 'days out'),
  readyToReturn: has('Date Ready to Return', 'ready to return'),
  remarks: eq('Remarks', 'remarks'),
};

const TABS: TabSpec[] = [
  {
    sheet: 'Available  ST  TD  Workshop',
    sourceTab: 'AVAILABLE',
    plate: H.vehicle,
    fields: {
      category: { header: FIRST_COLUMN, coerce: clean },
      parking: { header: H.parking, coerce: clean },
      obu_unit: { header: H.obu, coerce: clean },
      make_model: { header: H.make, coerce: clean },
      colour: { header: H.colour, coerce: clean },
      ord_date: { header: H.ord, coerce: toDateText },
      status: { header: H.status, coerce: clean },
      age_years: { header: starts('Age Yr', 'age'), coerce: toAge },
      // The first of the sheet's two "Mileage" columns, as before.
      mileage: { header: eq('Mileage', 'mileage'), coerce: cleanNum },
      contract_end_date: { header: H.contractEnd, coerce: toDateText },
      vep_install: { header: H.vep, coerce: toDateText },
      date_out: { header: H.dateOut, coerce: toDateText },
      days_out: { header: H.daysOut, coerce: cleanNum },
      date_ready_to_return: { header: H.readyToReturn, coerce: toDateText },
      remarks: { header: H.remarks, coerce: clean },
      cartrack: { header: eq('Cartrack', 'cartrack'), coerce: clean },
      car_park_location: { header: has('Car Park Location', 'car park location'), coerce: clean },
      in_car_camera: { header: has('In-Car Camera', 'camera'), coerce: clean },
      ownership: { header: eq('Ownership', 'ownership'), coerce: clean },
      location: { header: eq('Location', 'location'), coerce: clean },
      replacement_info: { header: starts('Replacement', 'replacement'), coerce: clean },
      le: { header: eq('LE', 'le'), coerce: clean },
      customer: { header: eq('Customer', 'customer'), coerce: clean },
      reservation_date: { header: starts('Reservation Date', 'reservation'), coerce: toDateText },
      test_drive_datetime: { header: starts('Test Drive Date / Time', 'test drive'), coerce: toDateTimeText },
      roll_out_date: { header: starts('Roll-out Date', 'roll-out', 'roll out'), coerce: toDateText },
      rental_period_st: { header: has('Rental Period (ST)', '(st)'), coerce: clean },
      rental_period_lt: { header: has('Rental Period (LT)', '(lt)'), coerce: clean },
    },
  },
  {
    sheet: 'LOUST',
    sourceTab: 'LOUST',
    plate: H.vehicle,
    skipRow: (_r, category) => /^\*/.test(category ?? ''),
    fields: {
      category: { header: FIRST_COLUMN, coerce: clean },
      obu_unit: { header: H.obu, coerce: clean },
      parking: { header: H.parking, coerce: clean },
      // LOUST heads its make & model column "AIG".
      make_model: { header: { label: 'AIG (Make & Model)', match: (h: string) => h === 'aig' || h.startsWith('make') }, coerce: clean },
      colour: { header: H.colour, coerce: clean },
      ord_date: { header: H.ord, coerce: toDateText },
      status: { header: H.status, coerce: clean },
      vep_install: { header: H.vep, coerce: toDateText },
      contract_end_date: { header: H.contractEnd, coerce: toDateText },
      date_out: { header: H.dateOut, coerce: toDateText },
      days_out: { header: H.daysOut, coerce: cleanNum },
      date_ready_to_return: { header: H.readyToReturn, coerce: toDateText },
      remarks: { header: H.remarks, coerce: clean },
    },
  },
  {
    sheet: 'Long Term ',
    sourceTab: 'LONG_TERM',
    plate: H.vehicle,
    fields: {
      obu_unit: { header: H.obu, coerce: clean },
      make_model: { header: H.make, coerce: clean },
      colour: { header: H.colour, coerce: clean },
      ord_date: { header: H.ord, coerce: toDateText },
      status: { header: H.status, coerce: clean },
      date_out: { header: H.dateOut, coerce: toDateText },
      company: { header: eq('Company', 'company'), coerce: clean },
      sales: { header: eq('Sales', 'sales'), coerce: clean },
      contract_end_date: { header: H.contractEnd, coerce: toDateText },
    },
  },
];

/**
 * The Replacement Pool workbook's "Closed Rental List" tab → the app's Close
 * Rental list (source_tab CLOSE_RENTAL). Loaded by the Replacement Pool upload
 * and pull, not by this workbook's import. Full replace, like every tab here:
 * the sheet is the list (field report 2026-12-01: SMQ2659T was on the sheet's
 * Close Rental list but never reached the app).
 */
export const CLOSED_RENTAL_TAB: TabSpec = {
  sheet: 'Closed Rental List',
  sourceTab: 'CLOSE_RENTAL',
  plate: H.vehicle,
  fields: {
    category: { header: FIRST_COLUMN, coerce: clean },
    parking: { header: H.parking, coerce: clean },
    obu_unit: { header: starts('IU Unit', 'iu', 'obu'), coerce: clean },
    make_model: { header: H.make, coerce: clean },
    colour: { header: H.colour, coerce: clean },
    ord_date: { header: H.ord, coerce: toDateText },
    status: { header: H.status, coerce: clean },
    age_years: { header: starts('Age', 'age'), coerce: toAge },
    mileage: { header: eq('Mileage', 'mileage'), coerce: cleanNum },
    vep_install: { header: H.vep, coerce: toDateText },
    date_out: { header: H.dateOut, coerce: toDateText },
    sales: { header: eq('Sales', 'sales'), coerce: clean },
    date_ready_to_return: { header: has('Date to Return', 'to return'), coerce: toDateText },
    // "Remarks 2" carries the notes; "Remarks 1" the remote count ("2 Remotes").
    remarks: { header: eq('Remarks 2', 'remarks 2', 'remarks'), join: eq('Remarks 1', 'remarks 1'), coerce: clean },
    car_park_location: { header: has('Car Park Location', 'car park location'), coerce: clean },
  },
};

interface ResolvedColumns {
  plateIdx: number;
  /** -1 = the sheet has no such column: the field loads blank. */
  fieldIdx: Record<string, number>;
  /** Column of each field's optional `join` column (-1 = none). */
  joinIdx: Record<string, number>;
  /** Labels of the field columns the sheet does not have. */
  missing: string[];
}

/**
 * Each field's column on this sheet's header row (first match wins). Throws
 * only when the Vehicle No. column is missing; other missing columns are
 * returned so the preview can say which fields will load blank.
 */
function resolveColumns(spec: TabSpec, headerRow: readonly unknown[]): ResolvedColumns {
  const headers = headerRow.map(norm);
  const find = (h: Header): number => headers.findIndex((cell) => cell !== '' && h.match(cell));
  const plateIdx = find(spec.plate);
  if (plateIdx < 0) {
    throw new Error(`Sheet "${spec.sheet}" header has no "${spec.plate.label}" column — nothing was loaded.`);
  }
  const missing: string[] = [];
  const fieldIdx: Record<string, number> = {};
  const joinIdx: Record<string, number> = {};
  for (const [db, f] of Object.entries(spec.fields)) {
    const idx = f.header === FIRST_COLUMN ? 0 : find(f.header);
    if (idx < 0 && f.header !== FIRST_COLUMN) missing.push(f.header.label);
    fieldIdx[db] = idx;
    joinIdx[db] = f.join ? find(f.join) : -1;
  }
  return { plateIdx, fieldIdx, joinIdx, missing };
}

// Sizes mirror the fc_vehicle_availability DDL.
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

/** Added by scripts/add-vehicle-availability-parking-column.ts — may lag the code. */
const PARKING_COL = 'parking';
const PARKING_MIGRATION = 'scripts/add-vehicle-availability-parking-column.ts';

async function hasParkingColumn(pool: Awaited<ReturnType<typeof getPool>>): Promise<boolean> {
  const r = await pool.request().query(`
    SELECT 1 AS ok FROM sys.columns
    WHERE object_id = OBJECT_ID('fc_vehicle_availability') AND name = '${PARKING_COL}'
  `);
  return r.recordset.length > 0;
}

/**
 * Tedious/mssql sends NVARCHAR (TDS 0xE7) with the value's UTF-16 length in
 * the packet. If that exceeds the declared `NVarChar(n)` metadata — or the
 * value is `""` (length 0) — SQL Server rejects the RPC:
 *   Parameter N ("@col"): Data type 0xE7 has an invalid data length or metadata length.
 * Clamp to the column size and treat empty as NULL.
 */
export function clampNVarChar(size: number, value: string | null | undefined): string | null {
  if (value == null) return null;
  const s = String(value);
  if (s.length === 0) return null;
  if (size < 0) return s; // sql.MAX
  return s.length > size ? s.slice(0, size) : s;
}

interface ParsedRow { plate: string; values: Record<string, string | null> }
export interface ParsedTab { spec: TabSpec; rows: ParsedRow[]; skipped: number; missingColumns: string[] }

function fieldValue(r: unknown[], f: FieldSpec, idx: number, join: number): string | null {
  const main = idx < 0 ? null : f.coerce(r[idx]);
  const extra = join < 0 ? null : clean(r[join]);
  if (main && extra) return `${main} / ${extra}`;
  return main ?? extra;
}

/** One sheet's rows (header row first) → the tab's rows. */
function parseTab(spec: TabSpec, raw: unknown[][]): ParsedTab {
  const { plateIdx, fieldIdx, joinIdx, missing } = resolveColumns(spec, raw[0] ?? []);
  const rows: ParsedRow[] = [];
  let skipped = 0;
  for (const r of raw.slice(1)) { // index 0 = header row
    const plate = clean(r?.[plateIdx])?.toUpperCase() ?? null;
    if (!plate || (spec.skipRow && spec.skipRow(r, clean(r?.[0])))) {
      skipped++;
      continue;
    }
    const values: Record<string, string | null> = {};
    for (const [db, f] of Object.entries(spec.fields)) values[db] = fieldValue(r, f, fieldIdx[db], joinIdx[db]);
    rows.push({ plate, values });
  }
  return { spec, rows, skipped, missingColumns: missing };
}

export async function parseWorkbook(buffer: Buffer): Promise<ParsedTab[]> {
  // Dates as Excel serials: the coercers below (toDateText/toDateTimeText)
  // speak serial numbers, matching the raw SheetJS read this replaced.
  const wb = await readWorkbook(buffer, { dates: 'serial' });
  return TABS.map((spec) => {
    const ws = wb.sheets.get(spec.sheet);
    if (!ws) {
      throw new Error(
        `Sheet "${spec.sheet}" not found. Sheets in file: ${wb.sheetNames.map((n) => `"${n}"`).join(', ')}`,
      );
    }
    return parseTab(spec, ws.rows);
  });
}

/**
 * The Replacement Pool workbook's "Closed Rental List" tab, or null when the
 * workbook has no such tab (the Close Rental list is then left as it is).
 */
export async function parseClosedRentalList(buffer: Buffer): Promise<ParsedTab | null> {
  const wb = await readWorkbook(buffer, { dates: 'serial' });
  const ws = wb.sheets.get(CLOSED_RENTAL_TAB.sheet);
  return ws ? parseTab(CLOSED_RENTAL_TAB, ws.rows) : null;
}

/** The preview line for a tab: full replace, plus any column the sheet lacks. */
export function tabPreviewDetail(p: ParsedTab): string {
  return p.missingColumns.length > 0
    ? `Full replace — existing rows in this tab are removed first. Not in the sheet, left blank: ${p.missingColumns.join(', ')}`
    : 'Full replace — existing rows in this tab are removed first';
}

export async function previewVehicleAvailabilityUpload(buffer: Buffer): Promise<FixedUploadPreview> {
  const parsed = await parseWorkbook(buffer);
  const first = parsed[0];
  return {
    tabs: parsed.map((p) => ({
      name: `${p.spec.sourceTab} ("${p.spec.sheet}")`,
      rows: p.rows.length,
      skipped: p.skipped,
      detail: tabPreviewDetail(p),
    })),
    totalRows: parsed.reduce((n, p) => n + p.rows.length, 0),
    sample: {
      headers: ['Vehicle No', 'Category', 'Parking', 'Make & Model', 'Status', 'Customer'],
      rows: first.rows
        .slice(0, 8)
        .map((r) => [
          r.plate,
          r.values.category ?? '',
          r.values.parking ?? '',
          r.values.make_model ?? '',
          r.values.status ?? '',
          r.values.customer ?? '',
        ]),
    },
  };
}

export async function commitVehicleAvailabilityUpload(buffer: Buffer): Promise<FixedUploadCommitResult> {
  const [parsed, pool] = await Promise.all([parseWorkbook(buffer), getPool()]);
  return loadAvailabilityTabs(pool, parsed);
}

/** Full replace of each parsed tab in fc_vehicle_availability (DELETE by source_tab, then INSERT). */
export async function loadAvailabilityTabs(
  pool: Awaited<ReturnType<typeof getPool>>,
  parsed: readonly ParsedTab[],
): Promise<FixedUploadCommitResult> {
  const results: FixedUploadCommitResult['results'] = [];
  const errors: string[] = [];

  // Graceful degrade: the parking column migration needs DBA sign-off, so the
  // loader must keep working (minus Parking) until it has run.
  const parkingReady = await hasParkingColumn(pool);
  const cols = parkingReady ? DATA_COLS : DATA_COLS.filter((c) => c !== PARKING_COL);
  if (!parkingReady) {
    const skippedParking = parsed.reduce(
      (n, p) => n + p.rows.filter((r) => r.values[PARKING_COL] != null).length,
      0,
    );
    console.error(`[vehicle-availability upload] fc_vehicle_availability.${PARKING_COL} missing — run ${PARKING_MIGRATION}`);
    results.push({
      label: `Parking values skipped — column not migrated yet (run ${PARKING_MIGRATION})`,
      value: skippedParking,
      tone: 'warning',
    });
  }

  const insertSql = `
    INSERT INTO fc_vehicle_availability (source_tab, vehicle_no, ${cols.join(', ')})
    VALUES (@source_tab, @vehicle_no, ${cols.map((c) => `@${c}`).join(', ')})
  `;

  for (const p of parsed) {
    const { sourceTab } = p.spec;
    await pool.request()
      .input('t', sql.NVarChar(20), sourceTab)
      .query('DELETE FROM fc_vehicle_availability WHERE source_tab = @t');

    let inserted = 0;
    for (const row of p.rows) {
      try {
        const req = pool.request();
        req.input('source_tab', sql.NVarChar(20), sourceTab);
        req.input('vehicle_no', sql.NVarChar(20), clampNVarChar(20, row.plate));
        for (const c of cols) {
          const size = COL_SIZE[c];
          req.input(c, sql.NVarChar(size), clampNVarChar(size, row.values[c]));
        }
        await req.query(insertSql);
        inserted++;
      } catch (err) {
        errors.push(`[${sourceTab}] ${row.plate}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    results.push({ label: `${sourceTab} loaded`, value: inserted, tone: 'success' });
  }

  return { results, errors };
}
