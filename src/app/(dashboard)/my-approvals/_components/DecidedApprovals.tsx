'use client';

import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Pagination from '@/components/ui/Pagination';
import QueryState from '@/components/ui/QueryState';
import StatusBadge from '@/components/ui/StatusBadge';
import { usePagedRows } from '@/components/ui/table';
import { MY_DECIDED_KEY } from '../_lib/query-keys';
import { actionLabel, actionTone } from '../_lib/actionLabels';
import { formatAge, fullTimestamp, itemTitle, requesterLabel } from './approvalCard.helpers';
import { ApprovalsSkeleton } from './PendingApprovals';
import type { DecidedItem } from './decided.types';

const DECIDED_PAGE_SIZE = 25;

async function fetchDecided(): Promise<DecidedItem[]> {
  const res = await fetch('/api/workflow/my-approvals/decided');
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(failed.error || 'Failed to load decided approvals');
  }
  const json = (await res.json()) as { success?: boolean; data?: DecidedItem[]; error?: string };
  if (!json.success) throw new Error(json.error || 'Failed to load decided approvals');
  return json.data ?? [];
}

function DecidedRow({ item }: { item: DecidedItem }) {
  return (
    <li className="card p-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <p className="min-w-0 truncate text-base font-semibold tabular-nums text-charcoal" title={item.objectId}>
          {itemTitle(item)}
        </p>
        <StatusBadge tone={actionTone(item.decision)} size="sm">{actionLabel(item.decision)}</StatusBadge>
      </div>
      {item.subtitle && <p className="mt-0.5 truncate text-sm text-neutral-600" title={item.subtitle}>{item.subtitle}</p>}
      <p className="mt-1 text-sm text-neutral-500">
        Requested by <span className="font-medium text-neutral-700">{requesterLabel(item)}</span>
        <span aria-hidden> · </span>
        You decided <span title={fullTimestamp(item.decidedAt)}>{formatAge(item.decidedAt)}</span>
      </p>
      {item.comment && <p className="mt-1 text-sm leading-relaxed text-neutral-600">&ldquo;{item.comment}&rdquo;</p>}
    </li>
  );
}

function DecidedList({ items }: { items: DecidedItem[] }) {
  const paged = usePagedRows(items, 'decided', DECIDED_PAGE_SIZE);
  if (items.length === 0) {
    return <EmptyState title="Nothing decided yet" description="Requests you approve or reject show up here." />;
  }
  return (
    <>
      <ol className="space-y-2">
        {paged.rows.map((item) => <DecidedRow key={item.actionId} item={item} />)}
      </ol>
      <Pagination page={paged.page} pageCount={paged.pageCount} onPage={paged.setPage} total={paged.total} pageSize={paged.pageSize} noun="decision" />
    </>
  );
}

/** Requests the user already approved or rejected, newest first (last 100). */
export default function DecidedApprovals() {
  const query = useQuery({ queryKey: MY_DECIDED_KEY, queryFn: fetchDecided, refetchOnWindowFocus: false });
  return (
    <QueryState query={query} what="decided approvals" skeleton={<ApprovalsSkeleton />}>
      {query.data && <DecidedList items={query.data} />}
    </QueryState>
  );
}
