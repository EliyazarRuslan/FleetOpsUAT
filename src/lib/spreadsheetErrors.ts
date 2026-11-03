/**
 * Spreadsheet error literals ("#N/A", "#REF!", …).
 *
 * A broken VLOOKUP or formula exported as values arrives as the literal text
 * of the error. Importers must treat it as an empty cell, never store it.
 * Only the exact error tokens match (trimmed, case-insensitive): a plain
 * "N/A" typed by a user, or text that merely contains "#N/A", is kept.
 */

const ERROR_LITERALS: ReadonlySet<string> = new Set([
  '#N/A',
  '#REF!',
  '#VALUE!',
  '#NAME?',
  '#DIV/0!',
  '#NULL!',
  '#NUM!',
  '#SPILL!',
  '#CALC!',
  '#ERROR!',
]);

/** True when the cell holds nothing but a spreadsheet error token. */
export function isSpreadsheetErrorLiteral(value: unknown): boolean {
  return typeof value === 'string' && ERROR_LITERALS.has(value.trim().toUpperCase());
}

/** The cell value, or null when it is a spreadsheet error token. */
export function withoutSpreadsheetError<T>(value: T): T | null {
  return isSpreadsheetErrorLiteral(value) ? null : value;
}

/** Importer text cell: trimmed; blank, "NULL" and error literals → null. */
export function cleanCellText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (text === '' || text.toUpperCase() === 'NULL' || isSpreadsheetErrorLiteral(text)) return null;
  return text;
}
