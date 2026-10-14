'use client';

import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import StatusBadge from '@/components/ui/StatusBadge';
import type { AssignmentCard as AssignmentCardType } from '@/lib/mobile/types';
import { deriveAssignmentView, routeFor } from './assignment-card/assignmentCard.helpers';
import {
  AssignmentStatusLine,
  CompletedBadges,
  EarlyJobBadge,
  SeverityBadge,
  TypeBadge,
} from './assignment-card/AssignmentBadges';

interface AssignmentCardProps {
  assignment: AssignmentCardType;
  className?: string;
  /** A queued offline write (report / save) targets this job and has not
   *  reached the server yet — renders a "Pending sync" pill in the header. */
  pendingSync?: boolean;
}

/**
 * Mobile-web assignment row card. Mirrors the native Android AssignmentCard
 * composable — vehicle number (title), type badge, severity pill (breakdowns
 * only), 2-line summary, location + relative timestamp footer.
 */
export default function AssignmentCard({ assignment, className, pendingSync }: AssignmentCardProps) {
  const router = useRouter();
  const view = deriveAssignmentView(assignment);

  function handleClick() {
    router.push(routeFor(assignment));
  }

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
            {view.vehicleNumber}
          </span>
          <TypeBadge type={assignment.type} openRental={view.isOpenRental} />
          {pendingSync && (
            <StatusBadge tone="warning" size="sm">Pending sync</StatusBadge>
          )}
          {view.headerRef && (
            <span className="font-mono text-3xs text-neutral-500">
              {view.headerRef}
            </span>
          )}
        </div>

        {view.severity && (
          <SeverityBadge severity={view.severity} />
        )}

        {view.isCompletedJob && (
          <CompletedBadges reopenPending={view.isReopenPending} />
        )}
      </div>

      {/* ── Summary — 2 lines max ── */}
      <p className="mt-1.5 line-clamp-2 text-sm leading-snug text-neutral-700">
        {view.summary}
      </p>

      {assignment.type === 'DETAILING' && assignment.earlyJob?.state === 'SCHEDULED' && !assignment.earlyJob.departedAt && (
        <div className="mt-1.5">
          <EarlyJobBadge amount={assignment.earlyJob.amount} cutoff={assignment.earlyJob.cutoff} />
        </div>
      )}

      {view.detailNo && (
        <p className="mt-1 text-xs font-semibold text-neutral-600">
          Detail No. <span className="font-mono">{view.detailNo}</span>
        </p>
      )}

      {/* ── Assignment status: Pick Up By (active detailing jobs only) ── */}
      {view.showAssignmentStatus && (
        <AssignmentStatusLine pickUpBy={view.pickUpBy} />
      )}

      {/* ── Footer: location • relative time ── */}
      {view.meta && (
        <p className="mt-1.5 text-xs text-neutral-500">{view.meta}</p>
      )}
    </button>
  );
}
