// Sheet definitions → an xlsx buffer. Follows the same `xlsx` idiom as
// /api/export/[type], but writes from an explicit column list so the header
// row and column order are part of the report definition rather than an
// accident of object key order.
import * as XLSX from 'xlsx';
import type { ReportSheet } from './types';

/** Excel rejects these characters in sheet names and caps them at 31 chars. */
function sheetName(name: string, taken: Set<string>): string {
  const base = name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || 'Sheet';
  if (!taken.has(base)) {
    taken.add(base);
    return base;
  }
  for (let i = 2; i < 100; i += 1) {
    const suffix = ` ${i}`;
    const candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
  }
  return base;
}

export function buildWorkbook(sheets: readonly ReportSheet[]): Buffer {
  const workbook = XLSX.utils.book_new();
  const taken = new Set<string>();

  for (const sheet of sheets) {
    const header = sheet.columns.map((column) => column.label);
    const body = sheet.rows.map((row) => sheet.columns.map((column) => normalize(row[column.key])));
    const aoa: unknown[][] = sheet.note ? [[sheet.note], [], header, ...body] : [header, ...body];

    const worksheet = XLSX.utils.aoa_to_sheet(aoa);
    worksheet['!cols'] = sheet.columns.map((column, index) => ({
      wch: Math.min(46, Math.max(column.label.length + 2, widestCell(body, index))),
    }));
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName(sheet.name, taken));
  }

  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

function normalize(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function widestCell(body: readonly unknown[][], index: number): number {
  let widest = 0;
  for (const row of body) {
    const length = String(row[index] ?? '').length;
    if (length > widest) widest = length;
  }
  return widest + 2;
}
