'use client';

import { useMemo } from 'react';
import Button from '@/components/ui/Button';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import EmptyState from '@/components/ui/EmptyState';
import StatStrip from '@/components/ui/stat/StatStrip';
import ApprovalQueueCard from './ApprovalQueueCard';
import { countSla, groupByObjectType, type ApprovalGroup } from '../_lib/approvalGroups';
import type { PendingApprovalsQuery } from './usePendingApprovals';

export function ApprovalsSkeleton() {
  return (
    <div className="space-y-2" aria-hidden>
      {[0, 1, 2].map((i) => (
        // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- skeleton placeholders
        <div key={i} className="card space-y-2 p-4">
          <div className="h-4 w-48 animate-pulse rounded bg-neutral-100" />
          <div className="h-3 w-64 animate-pulse rounded bg-neutral-100" />
        </div>
      ))}
    </div>
  );
}

function CaughtUpIcon() {
  return (
    <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
    </svg>
  );
}

/** One object type: a plain section heading with its count, then full-width rows. */
function ApprovalGroupSection({ group }: { group: ApprovalGroup }) {
  const headingId = `group-${group.objectType}`;
  return (
    <section aria-labelledby={headingId}>
      <div className="mb-2 flex items-baseline gap-2">
        <h2 id={headingId} className="section-title">
          {group.label}
        </h2>
        <span className="text-sm tabular-nums text-neutral-500">{group.items.length} pending</span>
      </div>
      <div className="space-y-2">
        {group.items.map((item) => (
          <ApprovalQueueCard key={item.instanceId} item={item} />
        ))}
      </div>
    </section>
  );
}

function ApprovalGroups({ groups }: { groups: ApprovalGroup[] }) {
  if (groups.length === 0) {
    return (
      <EmptyState
        tone="success"
        icon={<CaughtUpIcon />}
        title="You're all caught up"
        description="Nothing is waiting on your approval right now."
      />
    );
  }
  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <ApprovalGroupSection key={group.objectType} group={group} />
      ))}
    </div>
  );
}

/** The pending inbox: SLA strip, then one section per object type. */
export default function PendingApprovals({ query }: { query: PendingApprovalsQuery }) {
  const { data, isPending, isError, error, refetch } = query;
  const items = useMemo(() => data?.data ?? [], [data]);
  const groups = useMemo(() => groupByObjectType(items), [items]);
  const sla = useMemo(() => countSla(items), [items]);

  return (
    <>
      {isError && (
        <ErrorInlineAlert
          message={error instanceof Error ? error.message : 'Failed to load approvals'}
          action={
            <Button variant="ghost" size="compact" onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      )}

      {/* Pending counts live on each section heading; the strip only flags
          SLA pressure across sections and hides itself when there is none. */}
      <StatStrip
        items={[
          { label: 'Overdue', value: sla.overdue, tone: 'danger' },
          { label: 'Due soon', value: sla.dueSoon, tone: 'warning' },
        ]}
      />

      {isPending ? <ApprovalsSkeleton /> : <ApprovalGroups groups={groups} />}
    </>
  );
}
