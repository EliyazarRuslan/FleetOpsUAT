import { SEMANTIC_TONE_CLASSES } from '@/components/ui/statusTones';
import type { SemanticTone } from '@/components/ui/StatusBadge';
import { statusTone } from '@/lib/status/statusTone';

/**
 * Replacement Pool status vocabulary — single source of truth shared by the
 * pool Table view (replacements/page.tsx) and the Board view (PoolBoard).
 *
 * `POOL_STATUS_TONE` is the one status→tone decision; the pill classes derive
 * from it. Rows carry no status tint — the status pill already shows it.
 * Tones resolve to the five canonical `--status-*` swatches in globals.css.
 */
const POOL_STATUSES = [
  'Available', 'Replacement', 'Workshop', 'Pending Close Rental', 'Pending QC',
  'Reserved For Replacement', 'Test Drive', 'Short Term', 'Reserved For Short Term', 'Interim',
];

/** Tone per pool status — derived from the shared status map. */
export const POOL_STATUS_TONE: Record<string, SemanticTone> = Object.fromEntries(
  POOL_STATUSES.map((status) => [status, statusTone(status)]),
);

export const POOL_STATUS_COLORS: Record<string, string> = Object.fromEntries(
  Object.entries(POOL_STATUS_TONE).map(([status, tone]) => [status, SEMANTIC_TONE_CLASSES[tone]]),
);

/** Pill classes for a pool status, falling back to the neutral wash. */
export function poolStatusPill(status: string): string {
  return SEMANTIC_TONE_CLASSES[POOL_STATUS_TONE[status] ?? 'neutral'];
}

/** Canonical status list (also the Board column order). */
export const POOL_STATUS_OPTIONS: string[] = [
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
