/**
 * Shared date-field helpers for inline date-picker columns.
 *
 * Fleet date columns are stored as free-text nvarchar in mixed formats
 * ("13 Mar 2024", "2 Sept 2026", ISO "2026-03-13"). Parsing is the strict
 * `parseDateParts` from `lib/format/date`, so a value it cannot read is never
 * turned into an invented date: the cell shows it verbatim and the picker
 * opens empty.
 */

import { fmtDate as fmtDateStandard, parseDateParts, type DateInput } from './format/date';

const pad2 = (n: number) => String(n).padStart(2, '0');

/** A stored cell value as the shared formatter's input. */
function asDateInput(v: unknown): DateInput {
  if (v == null || v instanceof Date || typeof v === 'number') return v;
  return String(v);
}

/** Any stored value → "13 Mar 2026": production's `lib/format/date` fmtDate (raw text when unreadable). */
export function fmtDate(v: unknown): string {
  return fmtDateStandard(asDateInput(v));
}

/** Any stored value → "2026-03-13" for input[type=date]. '' if unreadable. */
export function toISODate(v: unknown): string {
  if (v == null || v === '') return '';
  const p = parseDateParts(asDateInput(v));
  return p ? `${p.y}-${pad2(p.m)}-${pad2(p.d)}` : '';
}
