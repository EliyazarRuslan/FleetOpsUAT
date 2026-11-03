import type { StatusTone } from '@/components/ui/StatusBadge';
import { toISODate } from '@/lib/dateField';
import type { RecordHeaderMetric } from '@/components/ui/record/RecordHeader';
import { FLEET_MISSING_TOKENS, fmtDisplayDate, isMissing, joinParts } from '@/lib/display';
import { fmtDate } from '@/lib/format/date';

export function servicingBadge(level: string | null): { text: string; tone: StatusTone } | null {
  if (!level) return null;
  if (level.includes('4.Overdue')) return { text: 'Overdue', tone: 'danger' };
  if (level.includes('3.Servicing Due')) return { text: 'Servicing due', tone: 'warning' };
  if (level.includes('2.Due Soon')) return { text: 'Due soon', tone: 'warning' };
  if (level.includes('1.Not Due')) return { text: 'OK', tone: 'success' };
  return null;
}

// Vehicle-type tone mapping → semantic tone backed by status tokens.
export function vehicleTypeTone(type: string): StatusTone {
  if (type === 'PV') return 'info';
  if (type === 'CV') return 'info';
  return 'neutral';
}

export function s(v: unknown): string { return String(v ?? ''); }

// Format "2026-03-25" → "25 Mar 2026" — the STORED form EditDate writes back.
// Not a display helper (see @/lib/display); keep its output unchanged.
export function toDisplayDate(iso: string): string {
  if (!iso) return '';
  return fmtDate(iso);
}

// Coerce any stored date value to `yyyy-mm-dd` for `<input type="date">`.
export function toDateInput(iso: unknown): string {
  return toISODate(iso);
}

/** True when a fc_fleet_listing cell has no value (blank or the legacy "#N/A"). */
export function fleetMissing(v: unknown): boolean {
  return isMissing(v, FLEET_MISSING_TOKENS);
}

/**
 * "20 Sep 2026 (116000 km)" for a date + mileage pair, display only. Each
 * part is dropped when missing so "#N/A" never leaks; '' when both are.
 */
export function dateWithKm(date: unknown, km: unknown): string {
  const hasDate = !fleetMissing(date);
  const hasKm = !fleetMissing(km);
  const kmText = hasKm ? `${String(km).trim()} km` : '';
  if (hasDate && hasKm) return `${fmtDisplayDate(date)} (${kmText})`;
  return hasDate ? fmtDisplayDate(date) : kmText;
}

/** "6 mo / 10000 km". */
export function servicingIntervalText(months: unknown, km: unknown): string {
  return joinParts([{ value: months, suffix: ' mo' }, { value: km, suffix: ' km' }], ' / ', FLEET_MISSING_TOKENS);
}

/** "2.7 yrs" from the stored age, '' when missing or not a number. */
export function vehicleAgeText(age: unknown): string {
  if (fleetMissing(age)) return '';
  const n = Number(age);
  return Number.isFinite(n) ? `${Number(n.toFixed(1))} yrs` : String(age).trim();
}

/**
 * Days-to-due counter for the vehicle header ("SVC 12d"). Negative counts
 * read "3d" + overdue (text, not colour alone). Non-numeric text is shown
 * as-is; missing values drop the metric.
 */
export function daysToDueMetric(label: string, raw: unknown): RecordHeaderMetric | null {
  if (fleetMissing(raw)) return null;
  const text = String(raw).trim();
  const n = Number(text);
  if (!Number.isFinite(n)) return { label, value: text };
  return n < 0 ? { label, value: `${Math.abs(n)}d`, overdue: true } : { label, value: `${n}d` };
}
