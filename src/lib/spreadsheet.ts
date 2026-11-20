/**
 * Thin xlsx read/write layer over exceljs.
 *
 * Replaces the abandoned `xlsx` (SheetJS) package, whose npm release carries
 * unpatched prototype-pollution and ReDoS advisories. The API mirrors the
 * subset of SheetJS the codebase used (`sheet_to_json` with `header:1`,
 * object mode keyed by header, `aoa_to_sheet` + `book_append_sheet`), so
 * call sites change shape only where SheetJS was synchronous.
 *
 * Cell values are normalised to primitives: formulas resolve to their cached
 * result, rich text collapses to plain text, hyperlinks to their label,
 * errors to null. Dates come back per `dates`:
 *   - 'date'   → JS Date (UTC midnight for date-only cells)   [SheetJS cellDates:true]
 *   - 'serial' → Excel serial number                           [SheetJS raw:true]
 *   - 'text'   → 'yyyy-mm-dd'; numbers/booleans also stringified [SheetJS raw:false]
 */
import ExcelJS from 'exceljs';

export type CellValue = string | number | boolean | Date | null;
export type DateMode = 'date' | 'serial' | 'text';

export interface ReadOptions {
  dates?: DateMode;
}

export interface SheetData {
  name: string;
  /** Dense row-major grid, `null` for empty cells, header row included. */
  rows: CellValue[][];
}

export interface WorkbookData {
  sheetNames: string[];
  sheets: Map<string, SheetData>;
}

export interface SheetSpec {
  name: string;
  rows: readonly (readonly unknown[])[];
  /** Column widths in characters (SheetJS `wch`). */
  widths?: readonly number[];
}

const EXCEL_EPOCH_OFFSET_DAYS = 25_569; // 1970-01-01 as an Excel serial
const MS_PER_DAY = 86_400_000;

/** Excel column letters → 0-based index ('A' → 0, 'Z' → 25, 'AA' → 26). */
export function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1;
}

export function dateToSerial(date: Date): number {
  return date.getTime() / MS_PER_DAY + EXCEL_EPOCH_OFFSET_DAYS;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function isRichText(v: unknown): v is ExcelJS.CellRichTextValue {
  return typeof v === 'object' && v !== null && Array.isArray((v as ExcelJS.CellRichTextValue).richText);
}

/** A formula cell: its own formula, or one filled down from another cell (shared). */
function isFormula(v: unknown): v is ExcelJS.CellFormulaValue | ExcelJS.CellSharedFormulaValue {
  return typeof v === 'object' && v !== null && ('formula' in (v as object) || 'sharedFormula' in (v as object));
}

function isHyperlink(v: unknown): v is ExcelJS.CellHyperlinkValue {
  return typeof v === 'object' && v !== null && 'hyperlink' in (v as object);
}

function isError(v: unknown): v is ExcelJS.CellErrorValue {
  return typeof v === 'object' && v !== null && 'error' in (v as object);
}

/** Collapse an exceljs cell value to a primitive, before date-mode handling. */
function primitive(raw: ExcelJS.CellValue): CellValue {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') return raw;
  // A date-formatted cell whose number is outside what a date can hold comes
  // back as an Invalid Date; it has no usable value, so it reads as blank.
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  if (isRichText(raw)) return raw.richText.map((r) => r.text).join('');
  if (isFormula(raw)) {
    const result = raw.result;
    if (result === undefined || result === null) return null;
    if (isError(result)) return null;
    return primitive(result as ExcelJS.CellValue);
  }
  if (isHyperlink(raw)) {
    const text = raw.text;
    return isRichText(text) ? text.richText.map((r) => r.text).join('') : (text ?? raw.hyperlink);
  }
  if (isError(raw)) return null;
  // A cell shape this reader does not know has no value it can trust: blank,
  // never the text "[object Object]".
  return null;
}

function applyDateMode(value: CellValue, mode: DateMode): CellValue {
  if (mode === 'text') {
    if (value instanceof Date) return isoDate(value);
    if (typeof value === 'number') return String(value);
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    return value;
  }
  if (mode === 'serial' && value instanceof Date) return dateToSerial(value);
  return value;
}

function sheetToRows(ws: ExcelJS.Worksheet, mode: DateMode): CellValue[][] {
  const rowCount = ws.rowCount;
  const colCount = ws.columnCount;
  const rows: CellValue[][] = [];
  for (let r = 1; r <= rowCount; r += 1) {
    const row = ws.getRow(r);
    const cells: CellValue[] = [];
    for (let c = 1; c <= colCount; c += 1) {
      cells.push(applyDateMode(primitive(row.getCell(c).value), mode));
    }
    rows.push(cells);
  }
  return rows;
}

export async function readWorkbook(buffer: Buffer, options: ReadOptions = {}): Promise<WorkbookData> {
  const mode = options.dates ?? 'date';
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const sheets = new Map<string, SheetData>();
  const sheetNames: string[] = [];
  wb.eachSheet((ws) => {
    sheetNames.push(ws.name);
    sheets.set(ws.name, { name: ws.name, rows: sheetToRows(ws, mode) });
  });
  return { sheetNames, sheets };
}

/**
 * SheetJS object mode: header row → keys, blank rows dropped, blank headers
 * become `__EMPTY`, `__EMPTY_1`…, duplicate headers get `_1`, `_2`… suffixes.
 */
export function rowsToObjects(rows: readonly (readonly CellValue[])[]): Record<string, CellValue>[] {
  const [header = [], ...body] = rows;
  const keys: string[] = [];
  const seen = new Map<string, number>();
  let empties = 0;
  for (const h of header) {
    let key = h === null || h === undefined ? '' : String(h);
    if (key.length === 0) {
      key = empties === 0 ? '__EMPTY' : `__EMPTY_${empties}`;
      empties += 1;
    }
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    keys.push(n === 0 ? key : `${key}_${n}`);
  }
  const out: Record<string, CellValue>[] = [];
  for (const row of body) {
    if (row.every((v) => v === null || v === '')) continue;
    const obj: Record<string, CellValue> = {};
    keys.forEach((key, i) => {
      obj[key] = row[i] ?? null;
    });
    out.push(obj);
  }
  return out;
}

/** SheetJS `json_to_sheet`: header = keys in first-seen order across rows. */
export function objectsToRows(objects: readonly Record<string, unknown>[]): unknown[][] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const obj of objects) {
    for (const key of Object.keys(obj)) {
      if (!seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
  }
  return [keys, ...objects.map((obj) => keys.map((k) => obj[k] ?? null))];
}

function toCell(value: unknown): ExcelJS.CellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value;
  return String(value);
}

export async function writeWorkbook(sheets: readonly SheetSpec[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name);
    for (const row of sheet.rows) {
      ws.addRow(row.map(toCell));
    }
    sheet.widths?.forEach((width, i) => {
      ws.getColumn(i + 1).width = width;
    });
  }
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}
