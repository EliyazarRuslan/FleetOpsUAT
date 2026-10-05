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
 * "Parking" (car-park level, e.g. "TPY Lv3" / "R" / "S") sits at column B on
 * the Available sheet and column D on LOUST → fc_vehicle_availability.parking.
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

// ---- tab specs (column indices are contract-fixed) -------------------------
type Coerce = (v: unknown) => string | null;
interface TabSpec {
  sheet: string;
  sourceTab: 'AVAILABLE' | 'LOUST' | 'LONG_TERM';
  plateIdx: number;
  skipRow?: (r: unknown[]) => boolean;
  fields: Record<string, { idx: number; coerce: Coerce }>;
  /**
   * Header-drift guard: expected substring (lowercased) at key column indices.
   * The ops workbook gained a "Parking" column mid-sheet (first at index 3,
   * since 2026-09 at index 1) and every field after it silently loaded one
   * column off — fail loudly instead.
   */
  headerChecks: Record<number, string>;
}

const TABS: TabSpec[] = [
  {
    sheet: 'Available  ST  TD  Workshop',
    sourceTab: 'AVAILABLE',
    plateIdx: 3,
    headerChecks: {
      1: 'parking', 2: 'obu', 3: 'vehicle', 4: 'make', 10: 'contract end', 12: 'date out',
      13: 'days out', 14: 'ready to return', 16: 'remarks', 26: 'customer',
    },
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
    headerChecks: {
      2: 'vehicle', 3: 'parking', 9: 'contract end', 10: 'date out',
      11: 'days out', 12: 'ready to return', 14: 'remarks',
    },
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
    headerChecks: { 1: 'vehicle', 2: 'make', 6: 'date out', 9: 'contract end' },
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
interface ParsedTab { spec: TabSpec; rows: ParsedRow[]; skipped: number }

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
    const raw: unknown[][] = ws.rows;
    const header = raw[0] ?? [];
    const drift: string[] = [];
    for (const [idx, expected] of Object.entries(spec.headerChecks)) {
      const found = String(header[Number(idx)] ?? '');
      if (!found.toLowerCase().includes(expected)) {
        drift.push(`col ${idx}: expected "${expected}", found "${found}"`);
      }
    }
    if (drift.length > 0) {
      throw new Error(
        `Sheet "${spec.sheet}" header layout changed — column mapping would be wrong. ${drift.join('; ')}`,
      );
    }
    const rows: ParsedRow[] = [];
    let skipped = 0;
    for (const r of raw.slice(1)) { // index 0 = header row
      const plate = clean(r?.[spec.plateIdx])?.toUpperCase() ?? null;
      if (!plate || (spec.skipRow && spec.skipRow(r))) {
        skipped++;
        continue;
      }
      const values: Record<string, string | null> = {};
      for (const [db, f] of Object.entries(spec.fields)) values[db] = f.coerce(r[f.idx]);
      rows.push({ plate, values });
    }
    return { spec, rows, skipped };
  });
}

export async function previewVehicleAvailabilityUpload(buffer: Buffer): Promise<FixedUploadPreview> {
  const parsed = await parseWorkbook(buffer);
  const first = parsed[0];
  return {
    tabs: parsed.map((p) => ({
      name: `${p.spec.sourceTab} ("${p.spec.sheet}")`,
      rows: p.rows.length,
      skipped: p.skipped,
      detail: 'Full replace — existing rows in this tab are removed first',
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
