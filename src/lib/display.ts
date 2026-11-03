/**
 * Display-only formatting for record detail surfaces.
 *
 * Pure, no React. Nothing here is ever written back: stored values, API
 * payloads, `input[type=date]` values and PATCH bodies keep their own
 * formats (see `dateField.ts`, `fleetListing.helpers.toDisplayDate`).
 *
 * - Dates read "2 Nov 2026"; timestamps "2 Nov 2026, 14:05" in
 *   Asia/Singapore, 24-hour (production's `lib/format/date`, the one standard).
 * - Missing values render as an em dash.
 * - Unparseable non-blank text is returned RAW: legacy fleet columns are free
 *   text and a value we cannot read is still meaningful to the operator.
 */

import { fmtDate, fmtDateTime } from './format/date';

export const EM_DASH = '—';

/**
 * Placeholder tokens confirmed to mean "no value" in `fc_fleet_listing`-sourced
 * fields: the literal Excel lookup error the legacy sheet import left behind.
 * Everything else ("N/A", "NA", "NIL", "-", "TBC") is a real answer and is
 * shown verbatim. Pass explicitly; the default token list is empty.
 */
export const FLEET_MISSING_TOKENS = ['#N/A'] as const;

/** True for null/undefined/NaN/''/whitespace-only. Never true for "0", 0, "-" or "N/A". */
export function isBlank(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === 'number') return Number.isNaN(value);
  if (typeof value === 'string') return value.trim() === '';
  return false;
}

/** Display-only missing check: blank OR the whole trimmed value matches a token (case-insensitive). */
export function isMissing(value: unknown, tokens: readonly string[] = []): boolean {
  if (isBlank(value)) return true;
  if (tokens.length === 0) return false;
  const text = String(value).trim().toLowerCase();
  return tokens.some((token) => token.trim().toLowerCase() === text);
}

/** Text for a read-only cell. Missing → em dash, otherwise the trimmed value. */
export function displayText(value: unknown, tokens: readonly string[] = []): string {
  return isMissing(value, tokens) ? EM_DASH : String(value).trim();
}

export interface DisplayPart {
  value: unknown;
  suffix?: string;
}

/**
 * Compose a cell from several values ("6 mo / 10000 km"), dropping each
 * missing part first so a placeholder never leaks as "#N/A km". Returns ''
 * when every part is missing, so the caller falls back to the em dash.
 */
export function joinParts(parts: readonly DisplayPart[], separator = ' ', tokens: readonly string[] = []): string {
  return parts
    .filter((part) => !isMissing(part.value, tokens))
    .map((part) => `${String(part.value).trim()}${part.suffix ?? ''}`)
    .join(separator);
}

// ── Formatting ───────────────────────────────────────────────────────────────
// One date standard for the whole dashboard: production's `lib/format/date`
// ("2 Nov 2026", "2 Nov 2026, 14:05" in Singapore time, "Sep" not "Sept",
// unparseable / ambiguous text verbatim). These wrappers only add the record
// surfaces' empty-value rule: blank or an invalid Date → `emptyValue`.

function isInvalidInstant(value: unknown): boolean {
  if (value instanceof Date) return Number.isNaN(value.getTime());
  return typeof value === 'number' && Number.isNaN(new Date(value).getTime());
}

function emptyInput(value: unknown): boolean {
  return isBlank(value) || isInvalidInstant(value) || (typeof value !== 'string' && !(value instanceof Date) && typeof value !== 'number');
}

/** "2 Nov 2026" — see `fmtDate`. Blank / invalid Date → `emptyValue`. */
export function fmtDisplayDate(value: unknown, emptyValue: string = EM_DASH): string {
  if (emptyInput(value)) return emptyValue;
  return fmtDate(typeof value === 'string' ? value.trim() : (value as Date | number), emptyValue);
}

/** "2 Nov 2026, 14:05" (24-hour, SGT); a date-only input renders as the date alone. */
export function fmtDisplayDateTime(value: unknown, emptyValue: string = EM_DASH): string {
  if (emptyInput(value)) return emptyValue;
  return fmtDateTime(typeof value === 'string' ? value.trim() : (value as Date | number), emptyValue);
}
