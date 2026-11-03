/**
 * Strict, timezone-safe, day-first date parsing for values typed by people:
 * spreadsheet cells on upload and dates filed from the mobile forms.
 * IMPORTS AND REPORT WRITES ONLY — display paths use `fmtDate` & co. in
 * `date.ts`, which keep ambiguous numeric text verbatim.
 *
 * Singapore sources write numeric dates day-first, so "03/04/2026" is
 * 3 April 2026. `new Date(text)` gets this wrong twice: it reads numeric text
 * month-first (4 March), and it parses free text as LOCAL midnight, so
 * `toISOString()` on an SGT server lands a day early. This module never calls
 * `new Date(text)` on free text and builds every ISO string from y/m/d.
 *
 * Text is read as `parseDateParts(v) ?? yearFirst(v) ?? numericDayFirst(v)
 * ?? excelSerial(v)`: the display parser in `date.ts` owns ISO dates,
 * timestamps and named-month text (one implementation for both), and this
 * module only adds the forms an import needs on top of it.
 *
 * Accepted (each one calendar-checked — 31 Feb is rejected, not rolled over):
 *   2024-03-13                           ISO date               (parseDateParts)
 *   2024-03-13T10:00[:ss][Z|+08:00]      timestamp; zone-less = Singapore wall time (parseDateParts)
 *   13 Mar 2024, 13-Mar-24, 2 Sept 2026  named month, day first (parseDateParts; 2-digit year → 20yy)
 *   Mar 13, 2024                         named month, month first (parseDateParts)
 *   2024/3/13, 2024-3-13                 loose year-first       (yearFirst)
 *   13/03/2026, 3-4-2026, 3.4.2026       numeric DAY/MONTH/4-digit-year (numericDayFirst)
 *   45364                                Excel serial (opt-in: `allowSerial`) (excelSerial)
 *
 * Anything else — partial ("Mar 2024"), a 2-digit numeric year ("3/4/26"),
 * impossible (31/02/2026), remarks ("TBC") — returns null. Callers decide
 * whether to keep the raw text or report it; nothing here guesses.
 */
import { parseDateParts } from './date';

export interface DateParts {
  y: number;
  m: number; // 1-12
  d: number;
}

export interface SheetDateOptions {
  /** Treat a bare number (or numeric string) as an Excel date serial. */
  allowSerial?: boolean;
}

// "2024/3/13", "2024-3-13" — year first is unambiguous; parseDateParts takes only "2024-03-13".
const YEAR_FIRST = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
// "13/03/2026", "3-4-2026", "3.4.2026" — day first, 4-digit year only.
const NUMERIC_DMY = /^(\d{1,2})([/\-.])(\d{1,2})\2(\d{4})$/;
const SERIAL = /^\d{5}(?:\.\d+)?$/;

/** Excel serials for 1927-05-18 … 2173-10-14: wide enough for any fleet date, never a bare year. */
const SERIAL_MIN = 10_000;
const SERIAL_MAX = 99_999;
const EXCEL_EPOCH_OFFSET_DAYS = 25_569; // 1970-01-01 as an Excel serial
const MS_PER_DAY = 86_400_000;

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

function serialParts(serial: number): DateParts | null {
  if (!Number.isFinite(serial) || serial < SERIAL_MIN || serial > SERIAL_MAX) return null;
  return utcParts(new Date((Math.floor(serial) - EXCEL_EPOCH_OFFSET_DAYS) * MS_PER_DAY));
}

function yearFirst(text: string): DateParts | null {
  const m = YEAR_FIRST.exec(text);
  return m ? calendar(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

/** Numeric D/M/YYYY read DAY-first — the import-only reading `date.ts` deliberately refuses for display. */
function numericDayFirst(text: string): DateParts | null {
  const m = NUMERIC_DMY.exec(text);
  return m ? calendar(Number(m[4]), Number(m[3]), Number(m[1])) : null;
}

function excelSerial(text: string, options: SheetDateOptions): DateParts | null {
  return options.allowSerial && SERIAL.test(text) ? serialParts(Number(text)) : null;
}

function textParts(text: string, options: SheetDateOptions): DateParts | null {
  return parseDateParts(text) ?? yearFirst(text) ?? numericDayFirst(text) ?? excelSerial(text, options);
}

/**
 * Parse a person-entered date, day-first. A `Date` is read by its UTC
 * components (exceljs stores a cell's wall-clock date at UTC midnight).
 * Null for anything partial, ambiguous or impossible — never a guess.
 */
export function parseSheetDate(value: unknown, options: SheetDateOptions = {}): DateParts | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return utcParts(value);
  // Never hand a number to parseDateParts — it would read it as epoch millis.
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
