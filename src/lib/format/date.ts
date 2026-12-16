/**
 * The one date/time display format for the FleetOps dashboard.
 *
 *   date       9 Oct 2026
 *   date+time  9 Oct 2026, 16:29   (24h)
 *   time       16:29
 *   month      October 2026
 *   updated    Updated 16:29
 *
 * Every instant renders in Singapore time (see `sgTime.ts` for why the zone
 * must always be named); a zone-less ISO / SQL timestamp is Singapore
 * wall-clock time on every machine. Date-only 'yyyy-MM-dd' strings render
 * exactly as written. Legacy named-month dates ("2 Sept 2026", "13-Mar-2024",
 * "Mar 13, 2024", "18-Mar-26" → 2026) are parsed; anything else — partial ("Mar 2024"), numeric
 * d/m/y (ambiguous), impossible (31 Feb) — is shown verbatim, never guessed.
 *
 * Months come from a fixed table: `Intl` in en-SG/en-GB emits "Sept", which
 * breaks the three-letter column rhythm.
 */

const SG_TIME_ZONE = 'Asia/Singapore';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const ISO_DATE_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?$/i;
// "13 Mar 2024", "2 Sept 2026", "13-Mar-2024", "2 September 2026", "18-Mar-26"
const DAY_MONTH_YEAR = /^(\d{1,2})[\s\-./]+([A-Za-z]{3,9})\.?[\s\-./,]+(\d{4}|\d{2})$/;
// "Mar 13, 2024"
const MONTH_DAY_YEAR = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/;
const MONTH_NAMES = MONTHS_LONG.map((m) => m.toLowerCase());

// Hoisted: Intl construction is the expensive part and these run per row.
const SG_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: SG_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export type DateInput = Date | string | number | null | undefined;

interface Parts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number | null;
  minute: number | null;
  second: number | null;
}

function instantParts(date: Date): Parts {
  const parts = SG_PARTS.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? NaN);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') };
}

function monthIndex(word: string): number {
  const w = word.toLowerCase();
  if (w === 'sept') return 8;
  return MONTH_NAMES.findIndex((name) => w.length >= 3 && name.startsWith(w));
}

/** A real calendar date (rejects 31 Feb instead of rolling it into March). */
function calendarParts(year: number, month: number, day: number): Parts | null {
  if (month < 1 || month > 12 || day < 1) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return { year, month, day, hour: null, minute: null, second: null };
}

/** Named-month free text only; numeric d/m/y is ambiguous and deliberately not parsed. */
function freeTextParts(text: string): Parts | null {
  const dmy = DAY_MONTH_YEAR.exec(text);
  // A named month makes a 2-digit year unambiguous: 20yy, as the OBU sheet writes it.
  if (dmy) return calendarParts(dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]), monthIndex(dmy[2]) + 1, Number(dmy[1]));
  const mdy = MONTH_DAY_YEAR.exec(text);
  if (mdy) return calendarParts(Number(mdy[3]), monthIndex(mdy[1]) + 1, Number(mdy[2]));
  return null;
}

/** ISO / SQL timestamp; a zone-less one is Singapore wall-clock time. */
function timestampParts(text: string): Parts | null {
  const m = ISO_DATE_TIME.exec(text);
  if (!m) return null;
  const zone = m[3] ? m[3].toUpperCase() : '+08:00';
  const date = new Date(`${m[1]}T${m[2]}${zone}`);
  return Number.isNaN(date.getTime()) ? null : instantParts(date);
}

function stringParts(text: string): Parts | null {
  const iso = ISO_DATE.exec(text);
  if (iso) return calendarParts(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  return timestampParts(text) ?? freeTextParts(text);
}

function toParts(value: DateInput): Parts | null {
  if (value == null || value === '') return null;
  if (typeof value === 'string') return stringParts(value.trim());
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : instantParts(date);
}

/**
 * The strict calendar date behind every format here: ISO dates, instants and
 * zone-less timestamps (in Singapore time) and named-month text. Null for
 * anything partial, ambiguous (numeric d/m/y) or impossible — never a guess.
 * Shared with the date-picker prefill (`dateField.toISODate`).
 */
export function parseDateParts(value: DateInput): { y: number; m: number; d: number } | null {
  const p = toParts(value);
  return p ? { y: p.year, m: p.month, d: p.day } : null;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function dateLabel(p: Parts): string {
  return `${p.day} ${MONTHS_SHORT[p.month - 1]} ${p.year}`;
}

function timeLabel(p: Parts): string {
  return p.hour == null || p.minute == null ? '' : `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** Raw text when it could not be parsed; the fallback when empty. */
function unparsed(value: DateInput, fallback = ''): string {
  return typeof value === 'string' && value.trim() !== '' ? value : fallback;
}

// Year 1900 and earlier are placeholders. Keep them distinct from unparseable
// text (shown verbatim) and empty inputs (historically blank by default).
function displayParts(value: DateInput, fallback = '—'): Parts | string | null {
  const p = toParts(value);
  return p && p.year <= 1900 ? fallback : p;
}

/** "9 Oct 2026". */
export function fmtDate(value: DateInput, fallback?: string): string {
  return fmtDateTimeRange(value, null, fallback);
}

/** Planner heading with the weekday of the Singapore calendar date. */
export function fmtDateWithWeekday(value: DateInput, fallback?: string): string {
  const p = displayParts(value, fallback);
  if (typeof p === 'string') return p;
  if (!p) return unparsed(value, fallback);
  const weekday = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  return `${WEEKDAYS[weekday]} ${dateLabel(p)}`;
}

/** "9 Oct 2026, 16:29" — date only when the input carries no time. */
export function fmtDateTime(value: DateInput, fallback?: string): string {
  const p = displayParts(value, fallback);
  if (typeof p === 'string') return p;
  if (!p) return unparsed(value, fallback);
  const time = timeLabel(p);
  return time ? `${dateLabel(p)}, ${time}` : dateLabel(p);
}

/** Calendar cells and their unabridged accessible labels share the same day. */
export function fmtCalendarDay(value: DateInput, style: 'short' | 'long' | 'weekday' | 'heading'): string {
  const p = displayParts(value);
  if (typeof p === 'string') return p;
  if (!p) return unparsed(value, '—');
  const day = `${p.day} ${MONTHS_LONG[p.month - 1]}`;
  if (style === 'long') return `${day} ${p.year}`;
  if (style === 'short') return `${p.day} ${MONTHS_SHORT[p.month - 1]}`;
  const weekday = WEEKDAYS[new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()];
  return style === 'weekday' ? weekday.slice(0, 3) : `${weekday}, ${day}`;
}

/** Sync logs keep seconds so successive runs are distinguishable. */
export function fmtDateTimeWithSeconds(value: DateInput): string {
  const p = displayParts(value);
  if (typeof p === 'string') return p;
  if (!p) return unparsed(value, '—');
  return p.second == null ? dateLabel(p) : `${dateLabel(p)}, ${timeLabel(p)}:${pad2(p.second)}`;
}

/** "16:29". */
export function fmtTime(value: DateInput, fallback?: string): string {
  const p = displayParts(value, fallback);
  if (typeof p === 'string') return p;
  return (p && timeLabel(p)) || fallback || '';
}

/** Audit events can occur seconds apart. */
export function fmtTimeWithSeconds(value: DateInput, fallback = '—'): string {
  const p = displayParts(value, fallback);
  if (typeof p === 'string') return p;
  return p?.second == null ? fallback : `${timeLabel(p)}:${pad2(p.second)}`;
}

/** "October 2026" — from a 'yyyy-MM' month or any date input. */
export function fmtMonth(value: DateInput, fallback?: string): string {
  if (typeof value === 'string') {
    const m = ISO_MONTH.exec(value.trim());
    if (m) return Number(m[1]) <= 1900 ? fallback ?? '—' : `${MONTHS_LONG[Number(m[2]) - 1]} ${m[1]}`;
  }
  const p = displayParts(value, fallback);
  if (typeof p === 'string') return p;
  return p ? `${MONTHS_LONG[p.month - 1]} ${p.year}` : unparsed(value, fallback);
}

/** "Updated 16:29" for last-refreshed labels; '' with no timestamp. */
export function fmtUpdated(value: DateInput, fallback?: string): string {
  const p = displayParts(value, fallback);
  if (typeof p === 'string') return p;
  const time = p && timeLabel(p);
  return time ? `Updated ${time}` : fallback ?? '';
}

/** "5 Oct 2026 · 1130–1200" — a date plus a slot/time-range label on one line. */
export function fmtDateTimeRange(date: DateInput, range: string | null | undefined, fallback?: string): string {
  const p = displayParts(date, fallback);
  if (typeof p === 'string') return p;
  const day = p ? dateLabel(p) : unparsed(date, fallback);
  return range ? `${day} · ${range}` : day;
}
