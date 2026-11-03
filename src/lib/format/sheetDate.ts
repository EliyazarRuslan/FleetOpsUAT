/**
 * Strict, timezone-safe, day-first date parsing for values typed by people:
 * spreadsheet cells on upload and dates filed from the mobile forms.
 *
 * Singapore sources write numeric dates day-first, so "03/04/2026" is
 * 3 April 2026. `new Date(text)` gets this wrong twice: it reads numeric text
 * month-first (4 March), and it parses free text as LOCAL midnight, so
 * `toISOString()` on an SGT server lands a day early. This module never calls
 * `new Date(text)` on free text and builds every ISO string from y/m/d.
 *
 * Accepted (each one calendar-checked — 31 Feb is rejected, not rolled over):
 *   2024-03-13, 2024/3/13                ISO / year-first
 *   2024-03-13T10:00[:ss][Z|+08:00]      timestamp; zone-less = Singapore wall time
 *   13 Mar 2024, 13-Mar-24, 2 Sept 2026  named month, day first (2-digit year → 20yy)
 *   Mar 13, 2024                         named month, month first (unambiguous)
 *   13/03/2026, 3-4-2026, 3.4.2026       numeric DAY/MONTH/4-digit-year
 *   45364                                Excel serial (opt-in: `allowSerial`)
 *
 * Anything else — partial ("Mar 2024"), a 2-digit numeric year ("3/4/26"),
 * impossible (31/02/2026), remarks ("TBC") — returns null. Callers decide
 * whether to keep the raw text or report it; nothing here guesses.
 *
 * Compatible with `parseDateParts` in `src/lib/format/date.ts` on branch
 * sync/crm-parity: same `{ y, m, d }` shape and the same answers for every
 * input that one accepts. This adds the numeric day-first and serial forms
 * that an import needs, so on merge it can become
 * `parseDateParts(v) ?? numericDayFirst(v)`.
 */

export interface DateParts {
  y: number;
  m: number; // 1-12
  d: number;
}

export interface SheetDateOptions {
  /** Treat a bare number (or numeric string) as an Excel date serial. */
  allowSerial?: boolean;
}

const MONTH_NAMES = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

const ISO_DATE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const ISO_DATE_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?$/i;
// "13 Mar 2024", "2 Sept 2026", "13-Mar-2024", "2 September 2026", "18-Mar-26"
const DAY_MONTH_YEAR = /^(\d{1,2})[\s\-./]+([A-Za-z]{3,9})\.?[\s\-./,]+(\d{4}|\d{2})$/;
// "Mar 13, 2024"
const MONTH_DAY_YEAR = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/;
// "13/03/2026", "3-4-2026", "3.4.2026" — day first, 4-digit year only.
const NUMERIC_DMY = /^(\d{1,2})([/\-.])(\d{1,2})\2(\d{4})$/;
const SERIAL = /^\d{5}(?:\.\d+)?$/;

/** Excel serials for 1927-05-18 … 2173-10-14: wide enough for any fleet date, never a bare year. */
const SERIAL_MIN = 10_000;
const SERIAL_MAX = 99_999;
const EXCEL_EPOCH_OFFSET_DAYS = 25_569; // 1970-01-01 as an Excel serial
const MS_PER_DAY = 86_400_000;

const SG_DATE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Singapore',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

function monthIndex(word: string): number {
  const w = word.toLowerCase();
  if (w === 'sept') return 8;
  return MONTH_NAMES.findIndex((name) => w.length >= 3 && name.startsWith(w));
}

/** A real calendar date, or null (rejects 31 Feb instead of rolling into March). */
function calendar(y: number, m: number, d: number): DateParts | null {
  if (!Number.isInteger(y) || m < 1 || m > 12 || d < 1) return null;
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  return { y, m, d };
}

function utcParts(date: Date): DateParts | null {
  if (Number.isNaN(date.getTime())) return null;
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

function sgParts(date: Date): DateParts | null {
  if (Number.isNaN(date.getTime())) return null;
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(SG_DATE.formatToParts(date).find((p) => p.type === type)?.value ?? NaN);
  return calendar(get('year'), get('month'), get('day'));
}

function serialParts(serial: number): DateParts | null {
  if (!Number.isFinite(serial) || serial < SERIAL_MIN || serial > SERIAL_MAX) return null;
  return utcParts(new Date((Math.floor(serial) - EXCEL_EPOCH_OFFSET_DAYS) * MS_PER_DAY));
}

/** Zone-less timestamps are Singapore wall time; zoned ones become the Singapore date. */
function timestampParts(text: string): DateParts | null {
  const m = ISO_DATE_TIME.exec(text);
  if (!m) return null;
  if (!m[3]) {
    const [y, mo, d] = m[1].split('-').map(Number);
    return calendar(y, mo, d);
  }
  return sgParts(new Date(`${m[1]}T${m[2]}${m[3].toUpperCase()}`));
}

function textParts(text: string, options: SheetDateOptions): DateParts | null {
  const iso = ISO_DATE.exec(text);
  if (iso) return calendar(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const stamp = timestampParts(text);
  if (stamp) return stamp;

  const dmy = DAY_MONTH_YEAR.exec(text);
  if (dmy) {
    const year = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    return calendar(year, monthIndex(dmy[2]) + 1, Number(dmy[1]));
  }

  const mdy = MONTH_DAY_YEAR.exec(text);
  if (mdy) return calendar(Number(mdy[3]), monthIndex(mdy[1]) + 1, Number(mdy[2]));

  const num = NUMERIC_DMY.exec(text);
  if (num) return calendar(Number(num[4]), Number(num[3]), Number(num[1]));

  if (options.allowSerial && SERIAL.test(text)) return serialParts(Number(text));
  return null;
}

/**
 * Parse a person-entered date, day-first. A `Date` is read by its UTC
 * components (exceljs stores a cell's wall-clock date at UTC midnight).
 * Null for anything partial, ambiguous or impossible — never a guess.
 */
export function parseSheetDate(value: unknown, options: SheetDateOptions = {}): DateParts | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return utcParts(value);
  if (typeof value === 'number') return options.allowSerial ? serialParts(value) : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text === '' ? null : textParts(text, options);
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** "2026-04-03" from components — never via `toISOString()` on a local Date. */
export function isoFromParts(p: DateParts): string {
  return `${String(p.y).padStart(4, '0')}-${pad2(p.m)}-${pad2(p.d)}`;
}

/** `parseSheetDate` straight to 'yyyy-MM-dd', or null. */
export function toIsoDateDayFirst(value: unknown, options: SheetDateOptions = {}): string | null {
  const p = parseSheetDate(value, options);
  return p ? isoFromParts(p) : null;
}

/** UTC midnight of the parsed date — for Prisma `@db.Date` columns. */
export function toUtcDateDayFirst(value: unknown, options: SheetDateOptions = {}): Date | null {
  const p = parseSheetDate(value, options);
  return p ? new Date(Date.UTC(p.y, p.m - 1, p.d)) : null;
}

