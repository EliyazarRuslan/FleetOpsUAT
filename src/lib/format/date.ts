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
 * must always be named). Date-only 'yyyy-MM-dd' strings render exactly as
 * written. Legacy free-text dates ("2 Sept 2026") are parsed when possible
 * and otherwise shown verbatim rather than blanked.
 *
 * Months come from a fixed table: `Intl` in en-SG/en-GB emits "Sept", which
 * breaks the three-letter column rhythm.
 */

const SG_TIME_ZONE = 'Asia/Singapore';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

// Hoisted: Intl construction is the expensive part and these run per row.
const SG_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: SG_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export type DateInput = Date | string | number | null | undefined;

interface Parts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number | null;
  minute: number | null;
}

function instantParts(date: Date): Parts {
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(SG_PARTS.formatToParts(date).find((p) => p.type === type)?.value ?? NaN);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') };
}

function freeTextParts(text: string): Parts | null {
  // Free text has no zone of its own: Date parses it as local midnight, so
  // read the local components back to reproduce the date as written.
  const date = new Date(text.replace(/\bSept\b/gi, 'Sep'));
  if (Number.isNaN(date.getTime())) return null;
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(), hour: null, minute: null };
}

function stringParts(text: string): Parts | null {
  const iso = ISO_DATE.exec(text);
  if (iso) return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]), hour: null, minute: null };
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : instantParts(date);
  }
  return freeTextParts(text);
}

function toParts(value: DateInput): Parts | null {
  if (value == null || value === '') return null;
  if (typeof value === 'string') return stringParts(value.trim());
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : instantParts(date);
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function dateLabel(p: Parts): string {
  return `${p.day} ${MONTHS_SHORT[p.month - 1]} ${p.year}`;
}

function timeLabel(p: Parts): string {
  return p.hour == null || p.minute == null ? '' : `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** Raw text when it could not be parsed; the fallback when empty. */
function unparsed(value: DateInput, fallback: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value : fallback;
}

/** "9 Oct 2026". */
export function fmtDate(value: DateInput, fallback = ''): string {
  const p = toParts(value);
  return p ? dateLabel(p) : unparsed(value, fallback);
}

/** "9 Oct 2026, 16:29" — date only when the input carries no time. */
export function fmtDateTime(value: DateInput, fallback = ''): string {
  const p = toParts(value);
  if (!p) return unparsed(value, fallback);
  const time = timeLabel(p);
  return time ? `${dateLabel(p)}, ${time}` : dateLabel(p);
}

/** "16:29". */
export function fmtTime(value: DateInput, fallback = ''): string {
  const p = toParts(value);
  return p ? timeLabel(p) || fallback : fallback;
}

/** "October 2026" — from a 'yyyy-MM' month or any date input. */
export function fmtMonth(value: DateInput, fallback = ''): string {
  if (typeof value === 'string') {
    const m = ISO_MONTH.exec(value.trim());
    if (m) return `${MONTHS_LONG[Number(m[2]) - 1]} ${m[1]}`;
  }
  const p = toParts(value);
  return p ? `${MONTHS_LONG[p.month - 1]} ${p.year}` : unparsed(value, fallback);
}

/** "Updated 16:29" for last-refreshed labels; '' with no timestamp. */
export function fmtUpdated(value: DateInput): string {
  const time = fmtTime(value);
  return time ? `Updated ${time}` : '';
}

/** "5 Oct 2026 · 1130–1200" — a date plus a slot/time-range label on one line. */
export function fmtDateTimeRange(date: DateInput, range: string | null | undefined): string {
  const day = fmtDate(date);
  return range ? `${day} · ${range}` : day;
}
