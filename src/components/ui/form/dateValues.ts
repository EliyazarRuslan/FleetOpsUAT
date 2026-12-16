import { SG_TIME_ZONE, sgDateString } from '@/lib/sgTime';

/** "Mileage" + "km" → "Mileage (km)". Units belong in the label, not the value. */
export function withUnit(label: string, unit: string | undefined): string {
  return unit ? `${label} (${unit})` : label;
}

/** Singapore wall time as a `datetime-local` value: 'yyyy-MM-ddTHH:mm'. */
export function nowSgDateTimeInput(now: Date = new Date()): string {
  // polish-allow:date Machine value for a datetime-local input.
  const time = now.toLocaleTimeString('en-GB', {
    timeZone: SG_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return `${sgDateString(now)}T${time}`;
}

const DATETIME_LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;

/**
 * A `datetime-local` value in the free-text shape older registers stored
 * ("13/07/2026 0930HRS"), so a picker can feed a text column unchanged.
 */
export function legacyDateTimeText(value: string): string {
  const m = DATETIME_LOCAL.exec(value);
  if (!m) return '';
  const [, y, mo, d, h, mi] = m;
  return `${d}/${mo}/${y} ${h}${mi}HRS`;
}
