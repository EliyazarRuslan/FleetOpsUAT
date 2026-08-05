import type { SemanticTone } from '@/components/ui/StatusBadge';

/**
 * Replacement Pool status vocabulary — single source of truth shared by the
 * pool Table view (replacements/page.tsx) and the Board view (PoolBoard).
 *
 * `POOL_STATUS_TONE` is the one status→tone decision; the pill classes and the
 * table row tint are both derived from it, so a pill and its row can't disagree.
 * Tones resolve to the five canonical `--status-*` swatches in globals.css.
 */
export const POOL_STATUS_TONE: Record<string, SemanticTone> = {
  Available: 'success',
  Replacement: 'warning',
  Workshop: 'info',
  'Pending Close Rental': 'danger',
  'Pending QC': 'warning',
  'Reserved For Replacement': 'info',
  'Test Drive': 'info',
  'Short Term': 'warning',
  'Reserved For Short Term': 'info',
  Interim: 'info',
};

/** Pill wash per tone — literal classes so Tailwind's scanner sees them. */
const TONE_PILL: Record<SemanticTone, string> = {
  success: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  warning: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  danger: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
  info: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  neutral: 'bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)]',
};

/**
 * Faint row washes — the same tone at low alpha, so a tinted table row stays
 * readable under black body text while still signalling its status.
 */
const TONE_ROW: Record<SemanticTone, string> = {
  success: 'bg-[color-mix(in_srgb,var(--status-success-bg)_45%,transparent)]',
  warning: 'bg-[color-mix(in_srgb,var(--status-warning-bg)_45%,transparent)]',
  danger: 'bg-[color-mix(in_srgb,var(--status-danger-bg)_45%,transparent)]',
  info: 'bg-[color-mix(in_srgb,var(--status-info-bg)_45%,transparent)]',
  neutral: '',
};

export const POOL_STATUS_COLORS: Record<string, string> = Object.fromEntries(
  Object.entries(POOL_STATUS_TONE).map(([status, tone]) => [status, TONE_PILL[tone]]),
);

/** Pill classes for a pool status, falling back to the neutral wash. */
export function poolStatusPill(status: string): string {
  return TONE_PILL[POOL_STATUS_TONE[status] ?? 'neutral'];
}

/**
 * Row wash for a pool status. Only the statuses that mean "this vehicle is
 * committed somewhere" get a tint — Available and the terminal states stay plain
 * so the tint reads as a signal rather than decoration.
 */
const ROW_TINTED = new Set(['Replacement', 'Workshop', 'Reserved For Replacement']);

export function poolRowTint(status: string): string {
  if (!ROW_TINTED.has(status)) return '';
  return TONE_ROW[POOL_STATUS_TONE[status] ?? 'neutral'];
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
