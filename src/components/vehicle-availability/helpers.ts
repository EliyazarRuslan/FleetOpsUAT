import { fmtDate } from '@/lib/format/date';
import { POOL_DAYS_OUT_ALERT_DAYS, computeDaysOut } from '@/components/replacements/daysOut';
import type { AvailabilityRow } from './types';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/;
const DAY_MS = 86_400_000;

/** Days-out beyond this renders in danger tone — same rule as the Replacement Pool. */
export const DAYS_OUT_DANGER_THRESHOLD = POOL_DAYS_OUT_ALERT_DAYS;

/** Contract-end within this many days renders in warning tone. */
export const CONTRACT_END_SOON_DAYS = 90;

/** NVARCHAR date columns may hold non-ISO strings — only format real ISO dates. */
export function displayDate(value: string | null): string {
  if (!value || !value.trim()) return '—';
  return ISO_DATE_RE.test(value.trim()) ? fmtDate(value.trim()) : value;
}

export function displayText(value: string | null): string {
  return value?.trim() ? value : '—';
}

/** Collapse whitespace + lowercase so 'Reserved  for Short Term' matches deterministically. */
export function normalizeStatusKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function daysOutClass(daysOut: string | null): string {
  const n = Number(daysOut);
  return Number.isFinite(n) && n > DAYS_OUT_DANGER_THRESHOLD
    ? 'tabular-nums font-semibold text-[var(--status-danger-fg)]'
    : 'tabular-nums text-neutral-600';
}

export function contractEndClass(value: string | null): string {
  const t = parseIsoDateMs(value);
  if (t == null) return 'text-neutral-600';
  const now = Date.now();
  if (t < now) return 'font-semibold text-[var(--status-danger-fg)]';
  if (t - now <= CONTRACT_END_SOON_DAYS * DAY_MS) return 'font-medium text-[var(--status-warning-fg)]';
  return 'text-neutral-600';
}

/** Past-due or ending within CONTRACT_END_SOON_DAYS. */
export function isEndingSoon(value: string | null): boolean {
  const t = parseIsoDateMs(value);
  if (t == null) return false;
  return t - Date.now() <= CONTRACT_END_SOON_DAYS * DAY_MS;
}

function parseIsoDateMs(value: string | null): number | null {
  if (!value || !ISO_DATE_RE.test(value.trim())) return null;
  const t = new Date(value.trim()).getTime();
  return Number.isNaN(t) ? null : t;
}

/**
 * Replace the stored "No of Days Out" text (a frozen copy of the import sheet,
 * e.g. -46266 for rows with no Date Out) with the count computed from Date Out.
 * Null when there is no meaningful count — see computeDaysOut.
 */
export function withComputedDaysOut(row: AvailabilityRow, now?: Date): AvailabilityRow {
  const days = computeDaysOut(row.dateOut, { status: row.status, now });
  return { ...row, daysOut: days == null ? null : String(days) };
}
