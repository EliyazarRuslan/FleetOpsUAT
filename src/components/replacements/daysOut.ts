/**
 * "Days out" emphasis for the Replacement Pool. A count only turns red once a
 * cover has been out longer than this many days; below it the number is plain
 * text, so red always means "chase this one".
 */
export const POOL_DAYS_OUT_ALERT_DAYS = 30;

export function isDaysOutOverdue(days: number | null | undefined): boolean {
  return days != null && days > POOL_DAYS_OUT_ALERT_DAYS;
}

/** Text classes for a days-out value: danger past the threshold, neutral otherwise. */
export function poolDaysOutClass(days: number | null | undefined): string {
  return isDaysOutOverdue(days)
    ? 'font-semibold tabular-nums text-[var(--status-danger-fg)]'
    : 'tabular-nums text-neutral-600';
}
