'use client';

import EmptyState from '@/components/ui/EmptyState';
import { MobileCardSkeleton, TableRowSkeleton } from '../skeletons';
import AuditEventRow from './AuditEventRow';
import { dayKey, formatDayHeading } from './auditLabels';
import type { AuditEvent } from './groupEvents';

/** Loading placeholder shared by the Suspense fallback and the first fetch. */
export function ListSkeleton() {
  return (
    <div className="card overflow-hidden p-0">
      <div className="hidden md:block" aria-busy="true" aria-label="Loading activity">
        {Array.from({ length: 8 }).map((_, i) => (
          <TableRowSkeleton key={i} cols={5} />
        ))}
      </div>
      <div className="md:hidden" aria-busy="true" aria-label="Loading activity">
        {Array.from({ length: 6 }).map((_, i) => (
          <MobileCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

interface AuditLogListProps {
  errorMsg: string | null;
  showSkeleton: boolean;
  events: AuditEvent[];
  hasFilters: boolean;
}

/** Audit body: nothing while errored, skeleton on first load, empty state,
 *  otherwise the grouped event list with a heading at each day boundary. */
export default function AuditLogList({ errorMsg, showSkeleton, events, hasFilters }: AuditLogListProps) {
  if (errorMsg) return null;
  if (showSkeleton) return <ListSkeleton />;

  if (events.length === 0) {
    return (
      <EmptyState
        title={hasFilters ? 'No activity matches these filters' : 'No activity recorded yet'}
        description={
          hasFilters
            ? 'Widen the date range or clear a filter to see more.'
            : 'Changes will appear here as users edit data.'
        }
      />
    );
  }

  return (
    <div className="card overflow-hidden p-0">
      {events.map((event, i) => {
        const previous = events[i - 1];
        const newDay = !previous || dayKey(previous.at) !== dayKey(event.at);
        return (
          <div key={event.key}>
            {newDay && (
              /* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- relative day heading from a server ISO string; element suppresses hydration warning */
              <h3
                suppressHydrationWarning
                className="label-th border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-4 py-2 sm:px-5"
              >
                {formatDayHeading(event.at)}
              </h3>
            )}
            <AuditEventRow event={event} />
          </div>
        );
      })}
    </div>
  );
}
