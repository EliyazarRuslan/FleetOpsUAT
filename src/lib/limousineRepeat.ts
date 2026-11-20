/** Repeat Jobs — copy a limousine job onto other dates (pure helpers shared by
 *  POST /api/bookings/[id]/repeat and the Repeat Jobs tab). */
import { formatJobCodeLine, jobCodeOf } from '@/lib/limousineTrip';

/** At most this many dates per Repeat (one request, one transaction). */
export const MAX_REPEAT_DATES = 62;

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Whole days from one YYYY-MM-DD to another (UTC arithmetic — no DST drift). */
export function daysBetweenYmd(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** A YYYY-MM-DD moved by `days`. */
export function shiftYmd(ymd: string, days: number): string {
  if (!YMD_RE.test(ymd)) throw new Error('Date must be YYYY-MM-DD');
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The copy's end date: the source's span (a Disposal's end day, a next-day
 *  Transfer dropoff) kept from the new start date. */
export function repeatEndDate(sourceStart: string, sourceEnd: string, newStart: string): string {
  return shiftYmd(newStart, Math.max(0, daysBetweenYmd(sourceStart, sourceEnd)));
}

/** The source notes with its Job code line swapped for `code` (prepended when it had none). */
export function withJobCode(notes: string | null | undefined, code: string): string {
  const text = notes ?? '';
  const old = jobCodeOf(text);
  if (!old) return text ? `${formatJobCodeLine(code)}\n${text}` : formatJobCodeLine(code);
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.trim() === formatJobCodeLine(old));
  lines[at] = formatJobCodeLine(code);
  return lines.join('\n');
}
