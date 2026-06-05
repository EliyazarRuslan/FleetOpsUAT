/**
 * Shared date-field helpers for inline date-picker columns.
 *
 * Fleet date columns are stored as free-text nvarchar in mixed formats
 * ("13 Mar 2024", "2 Sept 2026", ISO "2026-03-13"). These normalize the
 * quirks (notably "Sept", which native Date parsing rejects) and degrade
 * gracefully: an unparseable value is shown verbatim rather than blanked.
 */

/** Fix month spellings native Date() rejects ("Sept" → "Sep"). */
export function normalizeDateStr(v: unknown): string {
  return String(v ?? '').replace(/\bSept\b/gi, 'Sep');
}

/** Any stored value → "2026-03-13" for input[type=date]. '' if unparseable. */
export function toISODate(v: unknown): string {
  if (!v) return '';
  const d = new Date(normalizeDateStr(v));
  if (isNaN(d.getTime())) return '';
  return d.toISOString().split('T')[0];
}

/** Any stored value → "13 Mar 2026" for display. Falls back to raw text if unparseable. */
export function fmtDate(v: unknown): string {
  if (!v) return '';
  const d = new Date(normalizeDateStr(v));
  if (isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' });
}
