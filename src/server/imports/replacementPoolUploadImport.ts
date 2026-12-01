/**
 * Replacement Pool workbook importer (Data Load → Replacement Pool).
 *
 * Parser for the ops workbook ("Replacement Pool Vehicle Availability
 * List.xlsx"): reads the "Replacement Pool" sheet. The header row is located
 * by content (the workbook carries KPI rows above it) and columns are resolved
 * by header NAME, not position — the sheet has gained columns over time (e.g.
 * "Parking") and positional mapping silently skews.
 *
 * Semantics: UPSERT by vehicle plate. Sheet fields overwrite existing rows;
 * new plates are inserted. `replacement_for` is NEVER touched — live
 * assignments made in the app survive a re-upload. Rows absent from the sheet
 * are kept (no delete).
 *
 * The same workbook's "Closed Rental List" tab fully replaces the app's Close
 * Rental list (fc_vehicle_availability, source_tab CLOSE_RENTAL). A workbook
 * without that tab, or with no vehicles on it, leaves the list as it is.
 *
 * Stateless: preview and commit both re-parse the uploaded buffer.
 */

import { randomBytes } from 'node:crypto';
import { readWorkbook, writeWorkbook } from '@/lib/spreadsheet';
import { getPool, sql } from '@/lib/db';
import type { FixedUploadPreview, FixedUploadCommitResult } from './fixedUploadTypes';
import {
  CLOSED_RENTAL_TAB,
  loadAvailabilityTabs,
  parseClosedRentalList,
  tabPreviewDetail,
  type ParsedTab,
} from './vehicleAvailabilityUploadImport';

const SHEET = 'Replacement Pool';
const HEADER_SCAN_LIMIT = 10;

function clean(v: unknown): string | null {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  if (!s || s === '#N/A' || s === '#NA' || s === '#REF!' || s === '#VALUE!') return null;
  return s;
}

function cleanDate(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  return null;
}

/** Normalize a header cell for matching: trim, collapse whitespace/newlines, lowercase. */
function normHeader(v: unknown): string {
  return String(v ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * fc_replacement_pool column ← sheet header (normalized). Headers are matched
 * by prefix so wordy variants ("Replacement (Accident Repairs / Servicing)")
 * still resolve.
 */
const HEADER_TO_COL: Array<{ header: string; col: string; date?: boolean }> = [
  { header: 'allocation', col: 'allocation' },
  { header: 'obu unit', col: 'obu_unit' },
  { header: 'make & model', col: 'make_model' },
  { header: 'colour', col: 'colour' },
  { header: 'ord', col: 'ord', date: true },
  { header: 'status', col: 'status' },
  { header: 'new remarks', col: 'new_remarks' },
  { header: 'vep install', col: 'vep_install' },
  { header: 'date out', col: 'date_out', date: true },
  { header: 'date ready to return', col: 'date_ready_to_return', date: true },
  { header: 'remarks', col: 'remarks' },
  { header: 'car park location based on driver submission', col: 'car_park_driver' },
  // "Parking" (car-park level: "Lv4", "TPY Lv1", "3"…) is what ops track as the
  // vehicle's car park — it feeds the Car Park column. The sheet's older
  // "Car Park Location" column (Spottis/Out) is deliberately NOT mapped so the
  // two never fight over car_park_location.
  { header: 'parking', col: 'car_park_location' },
  { header: 'in-car camera', col: 'in_car_camera' },
  { header: 'ownership', col: 'ownership' },
  { header: 'mileage', col: 'mileage' },
  { header: 'location', col: 'location' },
  { header: 'replacement', col: 'replacement_reason' },
  { header: 'le', col: 'le' },
  { header: 'customer', col: 'customer' },
  { header: 'reservation date', col: 'reservation_date', date: true },
];

/** Every pool column the sheet can fill (template round-trip check). */
export const REPLACEMENT_POOL_COLUMNS: readonly string[] = HEADER_TO_COL.map((s) => s.col);

const ACRONYMS = new Set(['obu', 'ord', 'vep', 'le']);

/** "obu unit" → "OBU Unit", "make & model" → "Make & Model". */
function headerLabel(header: string): string {
  return header
    .split(' ')
    .map((w) => (ACRONYMS.has(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

/**
 * Blank Data Load template: the "Replacement Pool" sheet with one header row
 * the parser recognises (columns are matched by name, so order is free).
 */
export async function buildReplacementPoolTemplate(): Promise<Buffer> {
  const header = ['Allocation', 'Vehicle', ...HEADER_TO_COL.filter((s) => s.col !== 'allocation').map((s) => headerLabel(s.header))];
  return writeWorkbook([{ name: SHEET, rows: [header] }]);
}

interface PoolRow {
  vehicle: string;
  values: Record<string, string | null>;
  dates: Record<string, string | null>;
}

interface ColumnHit { idx: number; col: string; date: boolean }

function resolveColumns(headerRow: unknown[]): { vehicleIdx: number; hits: ColumnHit[] } {
  const taken = new Set<string>();
  const hits: ColumnHit[] = [];
  let vehicleIdx = -1;
  headerRow.forEach((cell, idx) => {
    const h = normHeader(cell);
    if (!h) return;
    if (h === 'vehicle' || h === 'vehicle no.') {
      if (vehicleIdx === -1) vehicleIdx = idx;
      return;
    }
    // Exact match first, then prefix — longest spec wins via order + taken set.
    const spec =
      HEADER_TO_COL.find((s) => !taken.has(s.col) && h === s.header) ??
      HEADER_TO_COL.find((s) => !taken.has(s.col) && h.startsWith(s.header));
    if (spec) {
      taken.add(spec.col);
      hits.push({ idx, col: spec.col, date: !!spec.date });
    }
  });
  return { vehicleIdx, hits };
}

export async function parseWorkbook(
  buffer: Buffer,
): Promise<{ rows: PoolRow[]; skipped: number; mappedCols: string[] }> {
  const wb = await readWorkbook(buffer, { dates: 'date' });
  const ws = wb.sheets.get(SHEET);
  if (!ws) {
    throw new Error(
      `Sheet "${SHEET}" not found. Sheets in file: ${wb.sheetNames.map((n) => `"${n}"`).join(', ')}`,
    );
  }
  const raw: unknown[][] = ws.rows;

  // Locate the header row: first row (within the scan window) containing both
  // "Vehicle" and "Allocation" — the workbook has KPI/summary rows above it.
  let headerIdx = -1;
  for (let i = 0; i < Math.min(HEADER_SCAN_LIMIT, raw.length); i++) {
    const names = (raw[i] ?? []).map(normHeader);
    if (names.includes('vehicle') && names.includes('allocation')) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    throw new Error(`Sheet "${SHEET}" has no header row with "Vehicle" and "Allocation" columns`);
  }
  const { vehicleIdx, hits } = resolveColumns(raw[headerIdx] ?? []);
  if (vehicleIdx === -1) {
    throw new Error(`Sheet "${SHEET}" header row has no "Vehicle" column`);
  }

  const rows: PoolRow[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (let i = headerIdx + 1; i < raw.length; i++) {
    const r = raw[i] ?? [];
    const vehicle = clean(r[vehicleIdx])?.toUpperCase() ?? null;
    if (!vehicle || seen.has(vehicle)) {
      skipped++; // section divider / blank / duplicate plate
      continue;
    }
    seen.add(vehicle);
    const values: Record<string, string | null> = {};
    const dates: Record<string, string | null> = {};
    for (const hit of hits) {
      if (hit.date) dates[hit.col] = cleanDate(r[hit.idx]);
      else values[hit.col] = clean(r[hit.idx]);
    }
    rows.push({ vehicle, values, dates });
  }
  return { rows, skipped, mappedCols: hits.map((h) => h.col) };
}

/** Char limits per nvarchar column (from the fc_replacement_pool DDL). */
const TEXT_COL_CHARS: Record<string, number> = {
  allocation: 100, obu_unit: 50, make_model: 255, colour: 50, status: 50,
  new_remarks: 500, vep_install: 50, remarks: 1000, car_park_location: 100,
  car_park_driver: 100, in_car_camera: 50, ownership: 100, location: 100,
  replacement_reason: 255, le: 100, customer: 255,
};
const DATE_COLS = new Set(['ord', 'date_out', 'date_ready_to_return', 'reservation_date']);
// mileage is INT in the table — coerce separately.
const INT_COLS = new Set(['mileage']);

/** The Close Rental list rows to load, or why the list is left unchanged. */
function closedRentalPlan(tab: ParsedTab | null): { load: ParsedTab | null; note: string } {
  if (!tab) return { load: null, note: `No "${CLOSED_RENTAL_TAB.sheet}" sheet — Close Rental list left unchanged` };
  if (tab.rows.length === 0) return { load: null, note: 'No vehicles on the sheet — Close Rental list left unchanged' };
  return { load: tab, note: tabPreviewDetail(tab) };
}

export async function previewReplacementPoolUpload(buffer: Buffer): Promise<FixedUploadPreview> {
  const [{ rows, skipped }, closed, pool] = await Promise.all([parseWorkbook(buffer), parseClosedRentalList(buffer), getPool()]);
  const closedPlan = closedRentalPlan(closed);
  const existing = await pool.request().query('SELECT vehicle FROM fc_replacement_pool');
  const existingPlates = new Set(
    (existing.recordset as Array<{ vehicle: string | null }>).map((r) =>
      String(r.vehicle ?? '').toUpperCase(),
    ),
  );
  const updateCount = rows.filter((r) => existingPlates.has(r.vehicle)).length;

  return {
    tabs: [
      {
        name: SHEET,
        rows: rows.length,
        skipped,
        detail: 'Upsert by vehicle — assignments (replacement for) are preserved',
      },
      {
        name: `CLOSE_RENTAL ("${CLOSED_RENTAL_TAB.sheet}")`,
        rows: closed?.rows.length ?? 0,
        skipped: closed?.skipped ?? 0,
        detail: closedPlan.note,
      },
    ],
    totalRows: rows.length,
    newCount: rows.length - updateCount,
    updateCount,
    sample: {
      headers: ['Vehicle', 'Allocation', 'Make & Model', 'Status', 'Car Park (Parking)'],
      rows: rows
        .slice(0, 8)
        .map((r) => [
          r.vehicle,
          r.values.allocation ?? '',
          r.values.make_model ?? '',
          r.values.status ?? '',
          r.values.car_park_location ?? '',
        ]),
    },
  };
}

export async function commitReplacementPoolUpload(buffer: Buffer): Promise<FixedUploadCommitResult> {
  const [{ rows, skipped, mappedCols }, closed, pool] = await Promise.all([
    parseWorkbook(buffer),
    parseClosedRentalList(buffer),
    getPool(),
  ]);

  let created = 0;
  let updated = 0;
  const errors: string[] = [];

  const cols = mappedCols.filter((c) => TEXT_COL_CHARS[c] || DATE_COLS.has(c) || INT_COLS.has(c));
  const setClause = cols.map((c) => `${c} = @${c}`).join(', ');
  const insertCols = cols.join(', ');
  const insertVals = cols.map((c) => `@${c}`).join(', ');

  for (const row of rows) {
    try {
      const req = pool.request();
      req.input('id', sql.NVarChar(100), `rp_${randomBytes(12).toString('hex')}`);
      req.input('vehicle', sql.NVarChar(20), row.vehicle);
      for (const c of cols) {
        if (DATE_COLS.has(c)) {
          req.input(c, sql.Date, row.dates[c] ?? null);
        } else if (INT_COLS.has(c)) {
          const n = Number(String(row.values[c] ?? '').replace(/,/g, ''));
          req.input(c, sql.Int, Number.isFinite(n) && row.values[c] != null ? Math.round(n) : null);
        } else {
          const max = TEXT_COL_CHARS[c];
          const v = row.values[c];
          // status falls back to Available so upserted rows are never blank.
          const value = c === 'status' ? (v ?? 'Available') : v;
          req.input(c, sql.NVarChar(max), value == null ? null : value.slice(0, max));
        }
      }
      // Upsert keyed on vehicle. replacement_for is deliberately untouched.
      const result = await req.query(`
        UPDATE fc_replacement_pool SET ${setClause}, updated_at = GETDATE()
        WHERE UPPER(vehicle) = @vehicle;
        IF @@ROWCOUNT = 0
          INSERT INTO fc_replacement_pool (id, vehicle, ${insertCols}, created_at, updated_at)
          VALUES (@id, @vehicle, ${insertVals}, GETDATE(), GETDATE());
        SELECT @@ROWCOUNT AS inserted;
      `);
      const wasInserted = (result.recordset as Array<{ inserted: number }>)[0]?.inserted === 1;
      if (wasInserted) created++;
      else updated++;
    } catch (err) {
      errors.push(`${row.vehicle}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const closedPlan = closedRentalPlan(closed);
  const closedLoad = closedPlan.load
    ? await loadAvailabilityTabs(pool, [closedPlan.load])
    : { results: [{ label: closedPlan.note, value: 0, tone: 'warning' as const }], errors: [] };

  return {
    results: [
      { label: 'created', value: created, tone: 'success' },
      { label: 'updated', value: updated, tone: 'info' },
      { label: 'skipped rows', value: skipped, tone: skipped > 0 ? 'warning' : 'neutral' },
      ...closedLoad.results,
    ],
    errors: [...errors, ...closedLoad.errors],
  };
}
