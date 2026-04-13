export const ALERT_LEVELS = ['NOT_DUE', 'DUE_SOON', 'SERVICING_DUE', 'OVERDUE'] as const;
export type AlertLevel = (typeof ALERT_LEVELS)[number];

export interface ServicingAlert {
  level: AlertLevel;
  label: string;
  color: 'green' | 'yellow' | 'orange' | 'red';
  daysUntilDue: number;
}

/**
 * Compute servicing alert level based on next service date.
 *
 * Boundaries (matching CCE Fleet Listing Excel logic):
 *   > 21 days  → NOT_DUE (green)
 *   1–21 days  → DUE_SOON (yellow)
 *   0 to -13   → SERVICING_DUE (orange) — past due, needs scheduling
 *   ≤ -14      → OVERDUE (red) — critical, must act now
 */
export function computeServicingAlertLevel(
  nextServiceDate: Date,
  today: Date = new Date(),
): ServicingAlert {
  const diffMs = nextServiceDate.getTime() - today.getTime();
  const daysUntilDue = Math.floor(diffMs / 86_400_000);

  if (daysUntilDue > 21) {
    return { level: 'NOT_DUE', label: '1. Not Due', color: 'green', daysUntilDue };
  }

  if (daysUntilDue > 0) {
    return { level: 'DUE_SOON', label: '2. Due Soon', color: 'yellow', daysUntilDue };
  }

  if (daysUntilDue > -14) {
    return { level: 'SERVICING_DUE', label: '3. Servicing Due', color: 'orange', daysUntilDue };
  }

  return { level: 'OVERDUE', label: '4. Overdue', color: 'red', daysUntilDue };
}
