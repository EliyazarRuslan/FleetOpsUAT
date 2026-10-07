// Last-servicing correction — the pure derivation the Fleet-row edit and its
// tests share. fc_fleet_listing keeps servicing figures as free text
// ("79,858", "8", "yyyy-mm-dd"), so everything is parsed before arithmetic
// and written back as plain digits / ISO dates.
import { parseMileage } from '@/lib/mileage';

const MAX_INTERVAL_MONTHS = 120;

/** Whole months from the legacy servicing_interval_months text; null when unusable. */
export function parseIntervalMonths(raw: unknown): number | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const cleaned = String(raw).trim();
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n >= 1 && n <= MAX_INTERVAL_MONTHS ? n : null;
}

/** yyyy-mm-dd plus whole months, clamped to the end of a shorter month (Excel EDATE). */
export function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export interface NextServicing {
  nextKm: number | null;
  nextDate: string | null;
}

/**
 * Next servicing from the corrected last servicing and the row's interval
 * columns — the same rule the fleet sheet applies (last + interval). A null
 * figure means "leave the stored value alone".
 */
export function deriveNextServicing(a: {
  lastKm: number;
  lastDate: string;
  intervalKm: unknown;
  intervalMonths: unknown;
}): NextServicing {
  const intervalKm = parseMileage(a.intervalKm);
  const intervalMonths = parseIntervalMonths(a.intervalMonths);
  return {
    nextKm: intervalKm == null ? null : a.lastKm + intervalKm,
    nextDate: intervalMonths == null ? null : addMonthsIso(a.lastDate, intervalMonths),
  };
}
