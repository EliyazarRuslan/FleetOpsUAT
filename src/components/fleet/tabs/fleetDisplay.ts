/**
 * Display-only clean-up for Fleet Listing values imported from the ops
 * workbook. The stored values are untouched.
 */

/** A day count as a number, or null for blanks / spreadsheet errors ("#N/A"). */
export function daysLeftNumber(value: unknown): number | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** "197d" / "-3d"; "—" when there is no numeric count (never "#N/Ad"). */
export function fmtDaysLeft(value: unknown): string {
  const n = daysLeftNumber(value);
  return n == null ? '—' : `${n}d`;
}

function matchCase(source: string, replacement: string): string {
  if (source === source.toUpperCase()) return replacement.toUpperCase();
  if (source[0] === source[0].toUpperCase()) return replacement[0].toUpperCase() + replacement.slice(1);
  return replacement;
}

/** Known typos in imported free text ("Repair competed" → "Repair completed"). */
export function fixKnownTypos(value: unknown): string {
  const text = value == null ? '' : String(value);
  return text.replace(/\bcompeted\b/gi, (word) => matchCase(word, 'completed'));
}
