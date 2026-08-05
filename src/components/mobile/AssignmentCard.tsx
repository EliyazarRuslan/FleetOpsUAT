'use client';

import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import StatusBadge from '@/components/ui/StatusBadge';
import { formatRelative } from '@/lib/mobile/format';
import type { AssignmentCard as AssignmentCardType } from '@/lib/mobile/types';

interface AssignmentCardProps {
  assignment: AssignmentCardType;
  className?: string;
}

/**
 * Mobile-web assignment row card. Mirrors the native Android AssignmentCard
 * composable — vehicle number (title), type badge, severity pill (breakdowns
 * only), 2-line summary, location + relative timestamp footer.
 */
export default function AssignmentCard({ assignment, className }: AssignmentCardProps) {
  const router = useRouter();

  function handleClick() {
    if (assignment.type === 'BREAKDOWN') {
      router.push(`/m/assignments/breakdown/${assignment.id}`);
      return;
    }
    if (assignment.isOpenRental) {
      router.push(`/m/rentals?jobId=${encodeURIComponent(assignment.id)}`);
      return;
    }
    router.push(`/m/assignments/detailing/${assignment.id}`);
  }

  const isBreakdown = assignment.type === 'BREAKDOWN';

  // Completed detailing jobs (from `?completed=1`) carry status COMPLETED —
  // render the green Completed badge + amber Pending Approval when a reopen
  // request is awaiting approval.
  const isCompletedJob = !isBreakdown && assignment.status === 'COMPLETED';
  const isReopenPending = isCompletedJob && assignment.reopenStatus === 'PENDING';

  // Derive display fields from the tagged union.
  const vehicleNumber =
    (isBreakdown ? assignment.vehicleNumber : (assignment.vehicleNumber ?? '—')) || '—';

  const isOpenRental = !isBreakdown && Boolean(assignment.isOpenRental);

  const summary = isBreakdown
    ? assignment.summary
    : isOpenRental
      ? `Open Rental${assignment.detailNo || assignment.jobRef ? ` • ${assignment.detailNo ?? assignment.jobRef}` : ''}`
      : (() => {
        // A job's workshop pairs can be assigned to different CCRs — show
        // only this CCR's scope(s) when the server scoped the card.
        const scope = assignment.assignedScope ?? assignment.jobScope;
        const parts = [assignment.purposeOfDetail, scope].filter(Boolean);
        return parts.length > 0 ? parts.join(' • ') : 'Detailing job';
      })();

  const location = isBreakdown
    ? (assignment.location ?? '')
    : (assignment.addressOfDetail ?? '');

  const timestamp = isBreakdown
    ? assignment.reportedAt
    : assignment.dispatchedAt;

  const relative = formatRelative(timestamp);

  const meta = [location, relative].filter(Boolean).join(' • ');
  const detailNo = !isBreakdown
    ? (assignment.assignedDetailNo ?? assignment.detailNo ?? assignment.jobRef ?? '').trim() || null
    : null;

  // Traffic-assigned CCR/SRT, set by the Send-to-Runner flow. Shown on active
  // detailing cards only — completed cards already carry status badges.
  const pickUpBy = isBreakdown ? null : (assignment.pickUpBy ?? '').trim() || null;
  const showAssignmentStatus = !isBreakdown && !isCompletedJob;

  return (
    <button
      type="button"
      onClick={handleClick}
      className={cn(
        'card w-full p-4 text-left',
        'active:scale-[0.985] transition-transform duration-100',
        'min-h-[44px] touch-manipulation',
        className,
      )}
    >
      {/* ── Header row: vehicle number + type badge + severity pill ── */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold text-[var(--color-charcoal)]">
            {vehicleNumber}
          </span>
          <TypeBadge type={assignment.type} openRental={isOpenRental} />
          {(assignment.type === 'DETAILING' ? assignment.assignedDetailNo ?? assignment.jobRef : assignment.jobRef) && (
            <span className="font-mono text-[10px] text-neutral-500">
              {assignment.type === 'DETAILING' ? assignment.assignedDetailNo ?? assignment.jobRef : assignment.jobRef}
            </span>
          )}
        </div>

        {isBreakdown && assignment.severity && (
          <SeverityBadge severity={assignment.severity} />
        )}

        {isCompletedJob && (
          <div className="flex shrink-0 items-center gap-1.5">
            <StatusBadge tone="success" size="sm">Completed</StatusBadge>
            {isReopenPending && (
              <StatusBadge tone="warning" size="sm">Pending Approval</StatusBadge>
            )}
          </div>
        )}
      </div>

      {/* ── Summary — 2 lines max ── */}
      <p className="mt-1.5 line-clamp-2 text-sm leading-snug text-neutral-700">
        {summary}
      </p>

      {!isBreakdown && detailNo && (
        <p className="mt-1 text-xs font-semibold text-neutral-600">
          Detail No. <span className="font-mono">{detailNo}</span>
        </p>
      )}

      {/* ── Assignment status: Pick Up By (active detailing jobs only) ── */}
      {showAssignmentStatus && (
        <p
          className={cn(
            'mt-1.5 text-xs font-medium',
            pickUpBy ? 'text-emerald-600' : 'text-amber-600',
          )}
        >
          {pickUpBy ? `Assigned to ${pickUpBy}` : 'Unassigned'}
        </p>
      )}

      {/* ── Footer: location • relative time ── */}
      {meta && (
        <p className="mt-1.5 text-xs text-neutral-500">{meta}</p>
      )}
    </button>
  );
}

// ── Internal presentational sub-components ────────────────────────────────────

function TypeBadge({ type, openRental }: { type: 'BREAKDOWN' | 'DETAILING'; openRental?: boolean }) {
  const isBreakdown = type === 'BREAKDOWN';
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em]',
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

function SeverityBadge({ severity }: { severity: string }) {
  const upper = severity.toUpperCase();
  const tone =
    upper === 'HIGH' || upper === 'CRITICAL'
      ? 'danger'
      : upper === 'MEDIUM' || upper === 'NORMAL'
        ? 'warning'
        : 'info';

  return <StatusBadge tone={tone} size="sm">{severity}</StatusBadge>;
}
