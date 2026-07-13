import type { StatusTone } from '@/components/ui/StatusBadge';

/**
 * Canonical vehicle-availability statuses (from the workbook "Status" legend tab)
 * mapped to StatusBadge tones. Keys are the canonical spellings as they appear
 * in the source data — note "Reserved  for Short Term" has a double space,
 * which is canonical.
 */
export const AVAILABILITY_STATUS_META: Record<string, { tone: StatusTone; description?: string }> = {
  Available: { tone: 'success' },
  'Test Drive': { tone: 'warning' },
  Workshop: { tone: 'warning' },
  Replacement: { tone: 'info' },
  'Reserved For Replacement': {
    tone: 'warning',
    description: 'Replacement booked in advance due to change of season',
  },
  'AIG Short Term': { tone: 'info' },
  'Reserved  for Short Term': { tone: 'warning' },
  'Reserved for Long Term': { tone: 'warning' },
  'C&C LOU': { tone: 'info' },
  'Short Term': { tone: 'info' },
  'Long Term': { tone: 'info' },
  LT: { tone: 'info' },
  'Pending Close Rental': { tone: 'warning' },
  'Pending QC': { tone: 'warning' },
  'Reserved for Consignment': { tone: 'warning' },
  'Reserved for Disposal': {
    tone: 'danger',
    description: 'Mark for Dispose still can use',
  },
  'Confirmed to Dispose': {
    tone: 'danger',
    description: 'Sold, pending Dealer collection',
  },
  'Laid up': { tone: 'danger' },
  'LT Standby': {
    tone: 'neutral',
    description: 'Replacement park at Customer place',
  },
  Limo: { tone: 'neutral' },
  'Safe Keep': { tone: 'neutral' },
  Staff: { tone: 'neutral' },
  'Pending Dealer collection': { tone: 'danger', description: 'Sold' },
  Interim: { tone: 'warning' },
  REPO: { tone: 'danger' },
};

/** Lowercase, trim, and collapse internal whitespace runs to a single space. */
function normalizeStatus(status: string): string {
  return status.trim().replace(/\s+/g, ' ').toLowerCase();
}

const NORMALIZED_TONE_LOOKUP: Record<string, StatusTone> = Object.fromEntries(
  Object.entries(AVAILABILITY_STATUS_META).map(([status, meta]) => [
    normalizeStatus(status),
    meta.tone,
  ]),
);

/**
 * Resolve a StatusBadge tone for a raw status value. Matching is
 * case-insensitive, ignores leading/trailing whitespace, and collapses
 * internal multiple spaces (so "Reserved  for Short Term" and
 * "reserved for short term" both resolve). Unknown values → 'neutral'.
 */
export function availabilityStatusTone(status: string | null): StatusTone {
  if (!status) return 'neutral';
  return NORMALIZED_TONE_LOOKUP[normalizeStatus(status)] ?? 'neutral';
}

/** Canonical status list for edit dropdowns, in legend order. */
export const AVAILABILITY_STATUS_OPTIONS: string[] = Object.keys(AVAILABILITY_STATUS_META);

const NORMALIZED_CANONICAL: Record<string, string> = Object.fromEntries(
  Object.keys(AVAILABILITY_STATUS_META).map((s) => [normalizeStatus(s), s]),
);

/**
 * Resolve raw input to the canonical status spelling (same normalization as
 * availabilityStatusTone). Unknown values → null.
 */
export function canonicalAvailabilityStatus(status: string): string | null {
  const trimmed = status.trim();
  if (!trimmed) return null;
  return NORMALIZED_CANONICAL[normalizeStatus(trimmed)] ?? null;
}

export type AvailabilityTabKey = 'close-rental' | 'available' | 'loust' | 'long-term';

export const AVAILABILITY_TABS: { key: AvailabilityTabKey; label: string }[] = [
  { key: 'close-rental', label: 'Close Rental' },
  { key: 'available', label: 'Available / ST / TD / Workshop' },
  { key: 'loust', label: 'LOUST' },
  { key: 'long-term', label: 'Long Term' },
];

/** UI tab key → fc_vehicle_availability.source_tab value. */
export const SOURCE_TAB_DB: Record<AvailabilityTabKey, string> = {
  'close-rental': 'CLOSE_RENTAL',
  available: 'AVAILABLE',
  loust: 'LOUST',
  'long-term': 'LONG_TERM',
};
