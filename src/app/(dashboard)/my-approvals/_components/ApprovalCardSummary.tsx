import StatusBadge from '@/components/ui/StatusBadge';
import { formatAge, fullTimestamp, itemTitle, requesterLabel, slaIndicator } from './approvalCard.helpers';
import type { PendingItem } from './ApprovalQueueCard';

interface ApprovalCardSummaryProps {
  item: PendingItem;
}

function SlaBadge({ item }: { item: PendingItem }) {
  // Derived at render time — never persisted (SLA-03).
  const sla = slaIndicator(item.dueAt, item.slaMinutes);
  if (sla === 'overdue') return <StatusBadge tone="danger" size="sm">Overdue</StatusBadge>;
  if (sla === 'due-soon') return <StatusBadge tone="warning" size="sm">Due soon</StatusBadge>;
  return null;
}

/**
 * Left side of an approval row: what is being approved (title + step/SLA
 * badges), the supporting line, then who asked and when.
 */
export default function ApprovalCardSummary({ item }: ApprovalCardSummaryProps) {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {/* Vehicle + job number when the object could be resolved; the raw
            id is the fallback, and stays available as the tooltip. */}
        <p className="min-w-0 truncate text-base font-semibold tabular-nums text-charcoal" title={item.objectId}>
          {itemTitle(item)}
        </p>
        <StatusBadge status={item.currentStepKey ?? item.status} size="sm" />
        <SlaBadge item={item} />
      </div>
      {item.subtitle && (
        <p className="mt-0.5 truncate text-sm text-neutral-600" title={item.subtitle}>
          {item.subtitle}
        </p>
      )}
      <p className="mt-1 text-sm text-neutral-500">
        Requested by <span className="font-medium text-neutral-700">{requesterLabel(item)}</span>
        <span aria-hidden> · </span>
        <span title={fullTimestamp(item.createdAt)}>{formatAge(item.createdAt)}</span>
      </p>
    </div>
  );
}
