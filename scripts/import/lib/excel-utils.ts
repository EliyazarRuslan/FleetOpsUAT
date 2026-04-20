/**
 * Shared utilities for Excel import scripts.
 *
 * Used by the four `scripts/import/*` importers that read workbook data from
 * `docs/Google Sheets/*.xlsx` and hand cleaned rows to downstream writers.
 *
 * Design notes:
 * - Every coercion helper is null-safe; bad input returns `null` (never throws).
 * - Excel serial dates are decoded via `XLSX.SSF.parse_date_code` and returned
 *   as UTC `Date` objects so callers can pipe directly into Prisma / SQL.
 * - Customer-name normalization is conservative — it strips common legal
 *   suffixes and collapses whitespace, but does not strip all punctuation.
 */

import * as XLSX from 'xlsx';

/* -------------------------------------------------------------------------- */
/* Workbook I/O                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Read a workbook file and return its sheet names in declaration order.
 *
 * @param path Absolute or CWD-relative path to the `.xlsx` file.
 * @returns Array of sheet names. Empty array on any read error.
 */
export function listSheets(path: string): string[] {
  try {
    const wb = XLSX.readFile(path);
    return Array.isArray(wb.SheetNames) ? [...wb.SheetNames] : [];
  } catch (err) {
    console.warn(`[excel-utils] listSheets failed for ${path}: ${String(err)}`);
    return [];
  }
}

/**
 * Read a single sheet as a 2D array of raw cell values.
 *
 * Trailing rows that are entirely empty (`null`/`undefined`/`''`) are removed.
 * Cells retain their native `xlsx` types (numbers stay numbers, Excel dates
 * come through as serial numbers unless `cellDates` is set — callers should
 * feed values through {@link excelDate} to normalize).
 *
 * @param path      Path to the workbook.
 * @param sheetName Name of the sheet to read.
 * @returns Rows × columns array. Empty array if the sheet is missing.
 */
export function readSheet(path: string, sheetName: string): unknown[][] {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.readFile(path);
  } catch (err) {
    console.warn(`[excel-utils] readSheet failed to open ${path}: ${String(err)}`);
    return [];
  }

  const sheet = wb.Sheets[sheetName];
  if (!sheet) {
    console.warn(`[excel-utils] readSheet: sheet "${sheetName}" not found in ${path}`);
    return [];
  }

  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: null,
    blankrows: false,
    raw: true,
  });

  // Strip trailing empty rows.
  let lastNonEmpty = rows.length - 1;
  while (lastNonEmpty >= 0 && isRowEmpty(rows[lastNonEmpty])) {
    lastNonEmpty--;
  }
  return rows.slice(0, lastNonEmpty + 1);
}

/**
 * Read a sheet as an array of objects keyed by the header row.
 *
 * @typeParam T             Row shape the caller expects.
 * @param path              Workbook path.
 * @param sheetName         Sheet to read.
 * @param headerRowIdx      Zero-based index of the row that carries headers.
 *                          Defaults to `0`. Rows above the header are skipped.
 * @returns Array of objects. Empty array if the sheet is missing or lacks a header.
 */
export function readSheetAsObjects<T = Record<string, unknown>>(
  path: string,
  sheetName: string,
  headerRowIdx: number = 0,
): T[] {
  const rows = readSheet(path, sheetName);
  if (rows.length <= headerRowIdx) return [];

  const headerRow = rows[headerRowIdx];
  if (!Array.isArray(headerRow)) return [];

  const headers = headerRow.map((cell, i) => {
    const key = trimStr(cell);
    return key ?? `__col_${i}`;
  });

  const out: T[] = [];
  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row) || isRowEmpty(row)) continue;
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = row[c] ?? null;
    }
    out.push(obj as T);
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* Value coercion                                                             */
/* -------------------------------------------------------------------------- */

const EXCEL_ERROR_SET: ReadonlySet<string> = new Set([
  '#N/A',
  '#REF!',
  '#DIV/0!',
  '#VALUE!',
  '#NAME?',
  '#NULL!',
  '#NUM!',
  '#GETTING_DATA',
  '#SPILL!',
  '#CALC!',
]);

/**
 * Convert an Excel cell value to a JavaScript `Date`.
 *
 * Supports:
 * - Excel serial numbers (decoded via `XLSX.SSF.parse_date_code`).
 * - `Date` instances (passed through).
 * - Strings — tries `Date.parse`, tolerating embedded newlines (e.g.
 *   `"14 May\n 2026"`), `DD/MM/YYYY`, and ISO formats.
 * - `null` / `undefined` / empty / Excel error strings → `null`.
 *
 * @param v Raw cell value.
 * @returns A `Date` in UTC when the date has no time component, otherwise the
 *          parsed instant. `null` if the value cannot be interpreted.
 */
export function excelDate(v: unknown): Date | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) {
    return Number.isNaN(v.getTime()) ? null : v;
  }

  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return null;
    try {
      const parsed = XLSX.SSF.parse_date_code(v);
      if (!parsed || parsed.y < 1900) return null;
      return new Date(
        Date.UTC(parsed.y, parsed.m - 1, parsed.d, parsed.H, parsed.M, parsed.S),
      );
    } catch (err) {
      console.warn(`[excel-utils] excelDate: serial ${v} parse failed: ${String(err)}`);
      return null;
    }
  }

  if (typeof v === 'string') {
    const cleaned = trimStr(v);
    if (cleaned === null) return null;
    if (EXCEL_ERROR_SET.has(cleaned.toUpperCase())) return null;

    // Collapse embedded newlines / extra spaces: "14 May\n 2026" → "14 May 2026"
    const normalized = cleaned.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();

    // Try DD/MM/YYYY or DD-MM-YYYY first (Date.parse is ambiguous / US-biased here).
    const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/.exec(normalized);
    if (dmy) {
      const day = Number(dmy[1]);
      const month = Number(dmy[2]);
      let year = Number(dmy[3]);
      if (year < 100) year += 2000;
      if (
        Number.isFinite(day) && Number.isFinite(month) && Number.isFinite(year) &&
        month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900
      ) {
        const d = new Date(Date.UTC(year, month - 1, day));
        if (!Number.isNaN(d.getTime())) return d;
      }
    }

    const parsed = Date.parse(normalized);
    if (!Number.isNaN(parsed)) return new Date(parsed);

    return null;
  }

  return null;
}

/**
 * Pass a value through, coercing Excel error strings (`#N/A`, `#REF!`, …) to
 * `null`. All other values are returned unchanged.
 */
export function nullIfError(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  const upper = v.trim().toUpperCase();
  return EXCEL_ERROR_SET.has(upper) ? null : v;
}

/**
 * Trim and collapse internal whitespace. Returns `null` for empty results and
 * Excel error strings. Non-string inputs are stringified via `String()`.
 */
export function trimStr(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = typeof v === 'string' ? v : String(v);
  const collapsed = s.replace(/\s+/g, ' ').trim();
  if (collapsed === '') return null;
  if (EXCEL_ERROR_SET.has(collapsed.toUpperCase())) return null;
  return collapsed;
}

/**
 * Parse a decimal/float-like value to `number` or `null`.
 *
 * Accepts numeric strings with thousands separators, currency symbols, leading
 * `+`/`-`, and parentheses for negatives (`"(1,234.50)"` → `-1234.5`).
 */
export function parseDecimal(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 1 : 0;

  const s = typeof v === 'string' ? v.trim() : String(v).trim();
  if (s === '' || EXCEL_ERROR_SET.has(s.toUpperCase())) return null;

  // Parentheses indicate a negative value.
  const negParen = /^\((.*)\)$/.exec(s);
  const body = negParen ? negParen[1] : s;

  // Strip currency symbols and thousands separators; keep sign, digits, decimal.
  const cleaned = body.replace(/[^0-9eE+\-.,]/g, '').replace(/,/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '+' || cleaned === '.') return null;

  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return negParen ? -n : n;
}

/**
 * Parse a value to an integer or `null`. Delegates to {@link parseDecimal} then
 * truncates toward zero.
 */
export function parseIntSafe(v: unknown): number | null {
  const d = parseDecimal(v);
  if (d === null) return null;
  return Math.trunc(d);
}

/**
 * Parse an Excel boolean-like value.
 *
 * Accepts `true`/`false`, `1`/`0`, `"yes"`/`"no"`, `"y"`/`"n"`, `"t"`/`"f"`,
 * checkmark characters, and Excel `TRUE`/`FALSE`. Returns `null` when the
 * value is ambiguous or empty.
 */
export function parseBool(v: unknown): boolean | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (v === 1) return true;
    if (v === 0) return false;
    return null;
  }

  const s = typeof v === 'string' ? v : String(v);
  const key = s.trim().toLowerCase();
  if (key === '') return null;

  const truthy = new Set([
    'true', 't', 'yes', 'y', '1', '✓', '✔', '☑', 'x', 'checked', 'on',
  ]);
  const falsy = new Set([
    'false', 'f', 'no', 'n', '0', '✗', '✘', '☐', 'unchecked', 'off',
  ]);
  if (truthy.has(key)) return true;
  if (falsy.has(key)) return false;
  return null;
}

/* -------------------------------------------------------------------------- */
/* Domain helpers                                                             */
/* -------------------------------------------------------------------------- */

const LEGAL_SUFFIX_RE = /\b(PTE\.?\s*LTD\.?|PVT\.?\s*LTD\.?|INC\.?|LLC|SDN\s*BHD|LIMITED|LTD\.?|CO\.?|CORPORATION|CORP\.?|COMPANY)\.?$/i;

/**
 * Normalize a customer name for dedup and joins:
 * - Collapses newlines / runs of whitespace into a single space.
 * - Strips trailing legal suffixes (`PTE LTD`, `PVT LTD`, `INC`, `LLC`,
 *   `SDN BHD`, `LIMITED`, `LTD`, `CO`, `CORP`, `COMPANY`).
 * - Removes trailing punctuation (`.`, `,`, `;`).
 * - Uppercases the result.
 *
 * Returns `null` for empty or whitespace-only input.
 */
export function normalizeCustomerName(s: string | null): string | null {
  if (s === null || s === undefined) return null;
  let name = s.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (name === '') return null;

  // Strip trailing legal suffixes, possibly multiple times
  // (e.g. "ACME CO. LTD." → "ACME").
  for (let i = 0; i < 3; i++) {
    const stripped = name.replace(LEGAL_SUFFIX_RE, '').trim();
    // Remove a single trailing punctuation char left behind.
    const trimmedPunct = stripped.replace(/[.,;]+$/, '').trim();
    if (trimmedPunct === name) break;
    name = trimmedPunct;
    if (name === '') return null;
  }

  return name.toUpperCase();
}

/**
 * Find a column index in a header row by name, with tolerance for case,
 * surrounding whitespace, and repeated internal whitespace.
 *
 * @param header Header row (typically `rows[0]` from {@link readSheet}).
 * @param name   Header label to search for.
 * @returns Zero-based column index, or `-1` if not found.
 */
export function colIndex(header: unknown[], name: string): number {
  if (!Array.isArray(header)) return -1;
  const needle = trimStr(name)?.toLowerCase();
  if (!needle) return -1;

  for (let i = 0; i < header.length; i++) {
    const cell = trimStr(header[i])?.toLowerCase();
    if (cell === needle) return i;
  }
  return -1;
}

/* -------------------------------------------------------------------------- */
/* Reporting                                                                  */
/* -------------------------------------------------------------------------- */

/** Per-sheet import outcome for {@link printReport}. */
export interface ImportResult {
  /** Source sheet label. */
  sheet: string;
  /** Total data rows read (excludes the header row). */
  rowsRead: number;
  /** Rows dropped as invalid, duplicate, or out-of-scope. */
  rowsSkipped: number;
  /** Rows that will be upserted / inserted. */
  rowsToWrite: number;
  /** Non-fatal row-level errors (row number is 1-based for humans). */
  errors: Array<{ row: number; msg: string }>;
  /** A small representative slice of parsed rows (pretty-printed in the report). */
  samples: unknown[];
}

/**
 * Pretty-print a table of {@link ImportResult} rows to stdout, followed by a
 * short error and sample section per sheet.
 *
 * Uses simple ASCII formatting so the output survives in CI logs.
 */
export function printReport(results: ImportResult[]): void {
  if (!Array.isArray(results) || results.length === 0) {
    process.stdout.write('[excel-utils] printReport: no results to display\n');
    return;
  }

  const headers = ['Sheet', 'Read', 'Skipped', 'ToWrite', 'Errors'];
  const rows = results.map((r) => [
    r.sheet,
    String(r.rowsRead),
    String(r.rowsSkipped),
    String(r.rowsToWrite),
    String(Array.isArray(r.errors) ? r.errors.length : 0),
  ]);

  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => r[i].length)),
  );

  const pad = (cell: string, w: number): string => cell + ' '.repeat(w - cell.length);
  const sep = '+' + widths.map((w) => '-'.repeat(w + 2)).join('+') + '+';
  const fmt = (cells: string[]): string =>
    '| ' + cells.map((c, i) => pad(c, widths[i])).join(' | ') + ' |';

  const lines: string[] = [];
  lines.push(sep);
  lines.push(fmt(headers));
  lines.push(sep);
  for (const row of rows) lines.push(fmt(row));
  lines.push(sep);

  for (const r of results) {
    if (Array.isArray(r.errors) && r.errors.length > 0) {
      lines.push('');
      lines.push(`Errors in "${r.sheet}":`);
      const shown = r.errors.slice(0, 20);
      for (const e of shown) {
        lines.push(`  row ${e.row}: ${e.msg}`);
      }
      if (r.errors.length > shown.length) {
        lines.push(`  ...and ${r.errors.length - shown.length} more`);
      }
    }

    if (Array.isArray(r.samples) && r.samples.length > 0) {
      lines.push('');
      lines.push(`Samples from "${r.sheet}" (first ${Math.min(r.samples.length, 3)}):`);
      for (const sample of r.samples.slice(0, 3)) {
        lines.push('  ' + safeJsonStringify(sample));
      }
    }
  }

  process.stdout.write(lines.join('\n') + '\n');
}

/* -------------------------------------------------------------------------- */
/* Array helpers                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Split an array into fixed-size chunks for bulk-insert batches.
 *
 * @param arr  Source array (not mutated).
 * @param size Positive batch size. Non-positive sizes yield `[arr]` unchanged.
 */
export function chunk<T>(arr: T[], size: number): T[][] {
  if (!Array.isArray(arr)) return [];
  if (!Number.isFinite(size) || size <= 0) return arr.length === 0 ? [] : [[...arr]];
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* Internal                                                                   */
/* -------------------------------------------------------------------------- */

function isRowEmpty(row: unknown): boolean {
  if (!Array.isArray(row)) return true;
  for (const cell of row) {
    if (cell === null || cell === undefined) continue;
    if (typeof cell === 'string' && cell.trim() === '') continue;
    return false;
  }
  return true;
}

function safeJsonStringify(v: unknown): string {
  try {
    return JSON.stringify(v, (_key, value) => {
      if (value instanceof Date) return value.toISOString();
      if (typeof value === 'bigint') return value.toString();
      return value;
    });
  } catch {
    return String(v);
  }
}
