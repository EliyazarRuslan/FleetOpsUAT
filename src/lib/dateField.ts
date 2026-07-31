/**
 * Shared date-field helpers for inline date-picker columns.
 *
 * Fleet date columns are stored as free-text nvarchar in mixed formats
 * ("13 Mar 2024", "2 Sept 2026", ISO "2026-03-13"). These normalize the
 * quirks (notably "Sept", which native Date parsing rejects) and degrade
 * gracefully: an unparseable value is shown verbatim rather than blanked.
 */

import { fmtIsoDate } from './sgTime';

/** Fix month spellings native Date() rejects ("Sept" → "Sep"). */
export function normalizeDateStr(v: unknown): string {
  return String(v ?? '').replace(/\bSept\b/gi, 'Sep');
}

/**
 * Any stored value → "2026-03-13" for input[type=date]. '' if unparseable.
 *
 * Free text like "13 Mar 2024" has no timezone of its own — `new Date(...)`
 * parses it as LOCAL midnight, so reading the LOCAL Y/M/D components back off
 * (instead of round-tripping through `toISOString()`, which is UTC and would
 * shift the date a day back in any UTC+ zone) reproduces the date as written.
 */
export function toISODate(v: unknown): string {
  if (!v) return '';
  const d = new Date(normalizeDateStr(v));
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Any stored value → "13 Mar 2026" for display. Falls back to raw text if unparseable. */
export function fmtDate(v: unknown): string {
  if (!v) return '';
  const iso = toISODate(v);
  return iso ? fmtIsoDate(iso) : String(v);
}
