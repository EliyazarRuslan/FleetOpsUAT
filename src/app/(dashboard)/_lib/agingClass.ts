/**
 * Age colouring for a day count — one scale shared by every surface that shows
 * "how long has this been sitting there" (replacement pool days-out, workshop
 * job duration, workshop dashboard days-in).
 *
 * Thresholds are inclusive: 7 days reads stale, 3 days reads warning.
 */
export const AGING_STALE_DAYS = 7;
export const AGING_WARN_DAYS = 3;

export function agingClass(days: number): string {
  if (days >= AGING_STALE_DAYS) return 'text-[var(--status-danger-fg)]';
  if (days >= AGING_WARN_DAYS) return 'text-[var(--status-warning-fg)]';
  return 'text-neutral-600';
}
