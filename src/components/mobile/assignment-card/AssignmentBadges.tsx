import { cn } from '@/lib/utils';
import StatusBadge from '@/components/ui/StatusBadge';

// ── Presentational sub-components for the mobile AssignmentCard ───────────────

export function TypeBadge({ type, openRental }: { type: 'BREAKDOWN' | 'DETAILING'; openRental?: boolean }) {
  const isBreakdown = type === 'BREAKDOWN';
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-[0.06em]',
        isBreakdown
          ? 'bg-red-50 text-red-600'
          : openRental
            ? 'bg-sky-50 text-sky-700'
            : 'bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]',
      )}
    >
      {isBreakdown ? 'Breakdown' : openRental ? 'Open Rental' : 'Detailing'}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: string }) {
  const upper = severity.toUpperCase();
  const tone =
    upper === 'HIGH' || upper === 'CRITICAL'
      ? 'danger'
      : upper === 'MEDIUM' || upper === 'NORMAL'
        ? 'warning'
        : 'info';

  return <StatusBadge tone={tone} size="sm">{severity}</StatusBadge>;
}

/** Completed detailing job — green Completed + amber Pending Approval when a
 *  reopen request is awaiting approval. */
export function CompletedBadges({ reopenPending }: { reopenPending: boolean }) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <StatusBadge tone="success" size="sm">Completed</StatusBadge>
      {reopenPending && (
        <StatusBadge tone="warning" size="sm">Pending Approval</StatusBadge>
      )}
    </div>
  );
}

/** Pick Up By line on active detailing cards: assigned (green) / unassigned (amber). */
export function AssignmentStatusLine({ pickUpBy }: { pickUpBy: string | null }) {
  return (
    <p
      className={cn(
        'mt-1.5 text-xs font-medium',
        pickUpBy ? 'text-emerald-600' : 'text-amber-600',
      )}
    >
      {pickUpBy ? `Assigned to ${pickUpBy}` : 'Unassigned'}
    </p>
  );
}

/** "$25 Early Job — depart before 08:30" — shown while the Early Job is scheduled. */
export function EarlyJobBadge({ amount, cutoff }: { amount: number; cutoff: string }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-md bg-[var(--color-primary-50)] px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-[0.06em] text-[var(--color-primary-dark)]">
      ${amount} Early Job — depart before {cutoff}
    </span>
  );
}
