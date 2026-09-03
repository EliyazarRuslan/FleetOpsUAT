import StatusBadge from '@/components/ui/StatusBadge';
import { formatAge, fullTimestamp, initiatorLabel, itemTitle, slaIndicator } from './approvalCard.helpers';
import type { PendingItem } from './ApprovalQueueCard';

interface ApprovalCardSummaryProps {
  item: PendingItem;
}

/**
 * Left column of the queue card: step badge, SLA indicator, age, title,
 * subtitle and requester.
 */
export default function ApprovalCardSummary({ item }: ApprovalCardSummaryProps) {
  // Derived at render time — never persisted (SLA-03).
  const sla = slaIndicator(item.dueAt, item.slaMinutes);

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <StatusBadge status={item.currentStepKey ?? item.status} size="sm" />
        {sla === 'overdue' && (
          <StatusBadge tone="danger" size="sm">
            Overdue
          </StatusBadge>
        )}
        {sla === 'due-soon' && (
          <StatusBadge tone="warning" size="sm">
            Due soon
          </StatusBadge>
        )}
        <span className="text-2xs font-medium text-neutral-400" title={fullTimestamp(item.createdAt)}>
          {formatAge(item.createdAt)}
        </span>
      </div>
      {/* Vehicle + job number when the object could be resolved; the raw
          id is the fallback, and stays available as the tooltip. */}
      <p className="mt-1.5 truncate text-sm font-semibold text-charcoal" title={item.objectId}>
        {itemTitle(item)}
      </p>
      {item.subtitle && (
        <p className="mt-0.5 truncate text-xs text-neutral-500">{item.subtitle}</p>
      )}
      <p className="mt-0.5 text-xs text-neutral-500">
        {/* A mobile CCR request is raised by the system on their behalf, so
            the object's own requester wins when it records one. */}
        Requested by{' '}
        <span className="font-medium text-neutral-700">
          {item.requestedBy ?? initiatorLabel(item)}
        </span>
      </p>
    </div>
  );
}
