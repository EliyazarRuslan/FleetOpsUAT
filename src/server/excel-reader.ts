import * as XLSX from 'xlsx';
import { readFileSync, statSync } from 'node:fs';

const EXCEL_PATH = '/Users/eliyazar/Downloads/CCE fleet Listing.xlsx';

let cachedWorkbook: XLSX.WorkBook | null = null;
let cachedMtime: number = 0;

/** Read CCE Fleet Listing Excel — cached in memory, refreshes if file modified */
function getWorkbook(): XLSX.WorkBook {
  try {
    const stat = statSync(EXCEL_PATH);
    if (cachedWorkbook && stat.mtimeMs === cachedMtime) {
      return cachedWorkbook;
    }
    const buf = readFileSync(EXCEL_PATH);
    cachedWorkbook = XLSX.read(buf, { type: 'buffer' });
    cachedMtime = stat.mtimeMs;
    return cachedWorkbook;
  } catch (e) {
    throw new Error(`CCE Fleet Listing Excel not found: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function excelDate(serial: unknown): string {
  if (typeof serial !== 'number' || serial < 1000) return String(serial ?? '');
  const epoch = new Date(1899, 11, 30);
  const d = new Date(epoch.getTime() + serial * 86_400_000);
  return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' });
}

function clean(val: unknown): string {
  if (val === undefined || val === null || val === '') return '';
  const s = String(val).trim();
  if (s === '#N/A' || s === '#REF!' || s === '#DIV/0!') return '';
  return s;
}

export interface SheetRow {
  [key: string]: unknown;
}

/** Read a sheet and return cleaned rows with mapped column names */
export function readSheet(
  sheetName: string,
  columnMap?: Record<string, string>,
  dateColumns?: string[],
): SheetRow[] {
  const wb = getWorkbook();
  const ws = wb.Sheets[sheetName];
  if (!ws) return [];

  const raw: Record<string, unknown>[] = XLSX.utils.sheet_to_json(ws, { defval: '' });

  return raw.map((row) => {
    const mapped: SheetRow = {};
    for (const [excelKey, value] of Object.entries(row)) {
      // Skip unnamed columns
      if (excelKey.startsWith('__EMPTY')) continue;

      // Map column name or camelCase the Excel header
      const key = columnMap?.[excelKey] ??
        excelKey.replace(/[^a-zA-Z0-9 ]/g, '').trim()
          .replace(/\s+(.)/g, (_, c) => c.toUpperCase())
          .replace(/^\w/, (c) => c.toLowerCase());

      // Convert Excel dates
      if (dateColumns?.includes(excelKey) || dateColumns?.includes(key)) {
        mapped[key] = excelDate(value);
      } else {
        mapped[key] = clean(value);
      }
    }
    return mapped;
  }).filter((row) => {
    // Skip rows where first column is empty
    const firstVal = Object.values(row)[0];
    return firstVal && String(firstVal).trim().length > 0;
  });
}
