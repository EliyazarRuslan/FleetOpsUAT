/**
 * Display-only formatting for record detail surfaces.
 *
 * Pure, no React. Nothing here is ever written back: stored values, API
 * payloads, `input[type=date]` values and PATCH bodies keep their own
 * formats (see `dateField.ts`, `fleetListing.helpers.toDisplayDate`).
 *
 * - Dates read "02 Nov 2026"; timestamps "02 Nov 2026, 14:05" in
 *   Asia/Singapore, 24-hour. September is always "Sep" (en-SG emits "Sept").
 * - Missing values render as an em dash.
 * - Unparseable non-blank text is returned RAW: legacy fleet columns are free
 *   text and a value we cannot read is still meaningful to the operator.
 */

import { SG_TIME_ZONE, isIsoDateString } from './sgTime';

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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// Hoisted: Intl construction is the expensive part and these run per cell.
const SG_PARTS = new Intl.DateTimeFormat('en-SG', {
  timeZone: SG_TIME_ZONE,
  day: '2-digit',
  month: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const ISO_DATE_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?$/i;
// "13 Mar 2024", "2 Sept 2026", "13-Mar-2024", "2 September 2026"
const DAY_MONTH_YEAR = /^(\d{1,2})[\s\-./]+([A-Za-z]{3,9})\.?[\s\-./,]+(\d{4})$/;
// "Mar 13, 2024"
const MONTH_DAY_YEAR = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/;

interface CalendarDate { year: number; month: number; day: number }
interface WallClock extends CalendarDate { hour: number; minute: number }

function monthIndex(word: string): number {
  const w = word.toLowerCase();
  if (w === 'sept') return 8;
  return MONTH_NAMES.findIndex((name) => w.length >= 3 && name.startsWith(w));
}

/** A real calendar date (rejects 31 Feb instead of rolling it into March). */
function calendarDate(year: number, month: number, day: number): CalendarDate | null {
  if (month < 0 || month > 11 || day < 1) return null;
  const probe = new Date(Date.UTC(year, month, day));
  return probe.getUTCMonth() === month && probe.getUTCDate() === day ? { year, month, day } : null;
}

/** Free-text named-month date. Numeric d/m/y is ambiguous and deliberately not parsed. */
function parseNamedDate(text: string): CalendarDate | null {
  const dmy = DAY_MONTH_YEAR.exec(text);
  if (dmy) return calendarDate(Number(dmy[3]), monthIndex(dmy[2]), Number(dmy[1]));
  const mdy = MONTH_DAY_YEAR.exec(text);
  if (mdy) return calendarDate(Number(mdy[3]), monthIndex(mdy[1]), Number(mdy[2]));
  return null;
}

/** ISO timestamp → instant. A zone-less timestamp is read as Singapore wall-clock time. */
function parseIsoInstant(text: string): Date | null {
  const m = ISO_DATE_TIME.exec(text);
  if (!m) return null;
  const zone = m[3] ? m[3].toUpperCase() : '+08:00';
  const date = new Date(`${m[1]}T${m[2]}${zone}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function sgWallClock(date: Date): WallClock {
  const parts = Object.fromEntries(SG_PARTS.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month) - 1,
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

function toInstant(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const dateText = ({ year, month, day }: CalendarDate) => `${pad(day)} ${MONTHS[month]} ${year}`;
const dateTimeText = (c: WallClock) => `${dateText(c)}, ${pad(c.hour)}:${pad(c.minute)}`;

type Parsed = { kind: 'date'; date: CalendarDate } | { kind: 'instant'; at: Date } | { kind: 'raw'; text: string } | null;

function parseDisplayValue(value: unknown): Parsed {
  if (isBlank(value)) return null;
  const instant = toInstant(value);
  if (instant) return { kind: 'instant', at: instant };
  if (value instanceof Date || typeof value === 'number') return null;
  const text = String(value).trim();
  if (isIsoDateString(text)) {
    const [y, m, d] = text.split('-').map(Number);
    return { kind: 'date', date: { year: y, month: m - 1, day: d } };
  }
  const at = parseIsoInstant(text);
  if (at) return { kind: 'instant', at };
  const named = parseNamedDate(text);
  if (named) return { kind: 'date', date: named };
  return { kind: 'raw', text };
}

/**
 * "02 Nov 2026". Accepts 'yyyy-MM-dd', ISO instants, Date, epoch ms and the
 * fleet free-text forms ("13 Mar 2024", "2 Sept 2026"). Date-only input is
 * never timezone-shifted; instants render as their Singapore date.
 * Unparseable non-blank text → raw; blank/invalid Date → `emptyValue`.
 */
export function fmtDisplayDate(value: unknown, emptyValue: string = EM_DASH): string {
  const parsed = parseDisplayValue(value);
  if (!parsed) return emptyValue;
  if (parsed.kind === 'raw') return parsed.text;
  return dateText(parsed.kind === 'date' ? parsed.date : sgWallClock(parsed.at));
}

/**
 * "02 Nov 2026, 14:05" — Asia/Singapore, 24-hour (h23, so midnight is 00:05,
 * never 24:05). A date-only input renders as the date alone.
 */
export function fmtDisplayDateTime(value: unknown, emptyValue: string = EM_DASH): string {
  const parsed = parseDisplayValue(value);
  if (!parsed) return emptyValue;
  if (parsed.kind === 'raw') return parsed.text;
  if (parsed.kind === 'date') return dateText(parsed.date);
  return dateTimeText(sgWallClock(parsed.at));
}
