/**
 * Replacement Pool status vocabulary — single source of truth shared by the
 * pool Table view (replacements/page.tsx) and the Board view (PoolBoard).
 *
 * Tone classes consolidate onto the five canonical status tones declared in
 * globals.css (`--status-*`) so the pool inherits the same legibility +
 * brand-cohesive palette as the rest of the app.
 */
export const POOL_STATUS_COLORS: Record<string, string> = {
  Available: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  Replacement: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  Workshop: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  'Pending Close Rental': 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
  'Pending QC': 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  'Reserved For Replacement': 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  'Test Drive': 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  'Short Term': 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  'Reserved For Short Term': 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  Interim: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
};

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
