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
    } else {
      router.push(`/m/assignments/detailing/${assignment.id}`);
    }
  }

  const isBreakdown = assignment.type === 'BREAKDOWN';

  // Derive display fields from the tagged union.
  const vehicleNumber =
    (isBreakdown ? assignment.vehicleNumber : (assignment.vehicleNumber ?? '—')) || '—';

  const summary = isBreakdown
    ? assignment.summary
    : (() => {
        const parts = [assignment.purposeOfDetail, assignment.jobScope].filter(Boolean);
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
          <TypeBadge type={assignment.type} />
          {assignment.jobRef && (
            <span className="font-mono text-[10px] text-neutral-500">
              {assignment.jobRef}
            </span>
          )}
        </div>

        {isBreakdown && assignment.severity && (
          <SeverityBadge severity={assignment.severity} />
        )}
      </div>

      {/* ── Summary — 2 lines max ── */}
      <p className="mt-1.5 line-clamp-2 text-sm leading-snug text-neutral-700">
        {summary}
      </p>

      {/* ── Footer: location • relative time ── */}
      {meta && (
        <p className="mt-1.5 text-xs text-neutral-500">{meta}</p>
      )}
    </button>
  );
}

// ── Internal presentational sub-components ────────────────────────────────────

function TypeBadge({ type }: { type: 'BREAKDOWN' | 'DETAILING' }) {
  const isBreakdown = type === 'BREAKDOWN';
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em]',
        isBreakdown
          ? 'bg-red-50 text-red-600'
          : 'bg-[var(--color-primary-50,#FEF3E2)] text-[var(--color-primary-dark,#B37A0E)]',
      )}
    >
      {isBreakdown ? 'Breakdown' : 'Detailing'}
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
