import { AVAILABILITY_STATUS_OPTIONS } from '@/lib/availabilityStatus';
import { statusLabel } from '@/lib/status/statusTone';
import { STANDBY_UNCATEGORISED } from '@/lib/standbyVehicles';

/**
 * The one status vocabulary for every Replacements tab (pool, the four
 * availability registers, standby). Stored values stay exactly as the
 * workbook / pool wrote them; this module only decides how they are
 * displayed, compared and filtered:
 *
 *   - display is sentence case ("Reserved for replacement")
 *   - casing / spacing variants compare equal ("Reserved  for Short Term")
 *   - "LT" and "Long Term" are one status, shown as "Long term"
 */

/** The one label for a vehicle with no category / group / allocation. */
export const UNCATEGORISED = STANDBY_UNCATEGORISED;

/** Stored spellings that mean the same status as another entry. */
const ALIASES: Record<string, string> = { lt: 'long term' };

/** Comparison key: trimmed, single-spaced, lower case, aliases merged. */
export function statusKey(raw: string | null | undefined): string {
  const key = (raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  return ALIASES[key] ?? key;
}

/** Display label in sentence case; "LT" reads "Long term". "—" when blank. */
export function statusDisplay(raw: string | null | undefined): string {
  const key = statusKey(raw);
  if (!key) return '—';
  const canonical = STATUS_OPTIONS.find((s) => statusKey(s) === key) ?? (raw ?? '').trim();
  return statusLabel(canonical.replace(/\s+/g, ' '));
}

/**
 * Every status an availability register may hold, in the workbook legend
 * order, one entry per display label (LT folds into Long Term).
 */
export const STATUS_OPTIONS: readonly string[] = AVAILABILITY_STATUS_OPTIONS.filter((s) => s !== 'LT');

/**
 * The Replacement Pool's statuses — a subset of STATUS_OPTIONS, in the pool's
 * own stored spelling (the pool API filters by exact value). Also the Board
 * column order.
 */
export const POOL_STATUS_OPTIONS: readonly string[] = [
  'Available',
  'Workshop',
  'Replacement',
  'Pending Close Rental',
  'Pending QC',
  'Reserved For Replacement',
  'Test Drive',
  'Short Term',
  'Reserved For Short Term',
  'Interim',
];

export interface StatusOption {
  value: string;
  label: string;
  count?: number;
}

const ORDER = new Map(STATUS_OPTIONS.map((s, i) => [statusKey(s), i] as const));

function orderOf(key: string): number {
  return ORDER.get(key) ?? Number.MAX_SAFE_INTEGER;
}

/**
 * Filter options from a tab's `stats.byStatus`: spelling variants merged into
 * one option (value = statusKey) with their counts summed, legend order first,
 * unknown statuses after in A→Z order.
 */
export function statusFilterOptions(byStatus: Record<string, number> | undefined): StatusOption[] {
  const merged = new Map<string, StatusOption>();
  for (const [raw, count] of Object.entries(byStatus ?? {})) {
    const key = statusKey(raw);
    if (!key) continue;
    const prev = merged.get(key);
    merged.set(key, { value: key, label: prev?.label ?? statusDisplay(raw), count: (prev?.count ?? 0) + count });
  }
  return [...merged.values()].sort((a, b) => orderOf(a.value) - orderOf(b.value) || a.label.localeCompare(b.label));
}

/** True when `raw` is any stored spelling of the filter key ('' matches all). */
export function matchesStatusKey(raw: string | null | undefined, key: string): boolean {
  return !key || statusKey(raw) === key;
}

/** The list entry a stored value corresponds to, or the value itself when unknown. */
export function storedValueFor(raw: string | null | undefined, list: readonly string[]): string {
  const key = statusKey(raw);
  return list.find((s) => statusKey(s) === key) ?? (raw ?? '').trim();
}

/** Editor options for a status picker; an unknown current value stays selectable. */
export function editableStatusOptions(current: string | null | undefined, list: readonly string[]): StatusOption[] {
  const options = list.map((s) => ({ value: s, label: statusDisplay(s) }));
  const value = (current ?? '').trim();
  const known = !value || list.some((s) => statusKey(s) === statusKey(value));
  return known ? options : [{ value, label: statusDisplay(value) }, ...options];
}
