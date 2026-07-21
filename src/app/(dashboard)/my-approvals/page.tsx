'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import EmptyState from '@/components/ui/EmptyState';
import ApprovalQueueCard, {
  type PendingItem,
} from './_components/ApprovalQueueCard';
import { MY_APPROVALS_KEY } from './_lib/query-keys';

interface MyApprovalsResponse {
  success: boolean;
  data?: PendingItem[];
  error?: string;
}

/**
 * Human-readable labels for the known object types. Falls back to a generic
 * humanizer so an unmapped type still renders sensibly rather than as a raw
 * SCREAMING_SNAKE key.
 */
const OBJECT_TYPE_LABELS: Record<string, string> = {
  QUOTATION: 'Quotation',
  DETAILING_REOPEN: 'Job Reopen',
  USER_REGISTRATION: 'User Registration',
};

function humanizeObjectType(objectType: string): string {
  return (
    OBJECT_TYPE_LABELS[objectType] ??
    objectType
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

/** Stable display order — known types first, then anything unexpected. */
const GROUP_ORDER = ['QUOTATION', 'DETAILING_REOPEN', 'USER_REGISTRATION'] as const;

interface ApprovalGroup {
  objectType: string;
  label: string;
  items: PendingItem[];
}

function groupByObjectType(items: PendingItem[]): ApprovalGroup[] {
  const buckets = new Map<string, PendingItem[]>();
  for (const item of items) {
    const existing = buckets.get(item.objectType);
    if (existing) {
      existing.push(item);
    } else {
      buckets.set(item.objectType, [item]);
    }
  }

  const known: ApprovalGroup[] = [];
  for (const type of GROUP_ORDER) {
    const groupItems = buckets.get(type);
    if (groupItems && groupItems.length > 0) {
      known.push({ objectType: type, label: humanizeObjectType(type), items: groupItems });
      buckets.delete(type);
    }
  }

  // Any remaining (unexpected) types, alphabetized for determinism.
  const extra: ApprovalGroup[] = Array.from(buckets.entries())
    .map(([objectType, groupItems]) => ({
      objectType,
      label: humanizeObjectType(objectType),
      items: groupItems,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return [...known, ...extra];
}

export default function MyApprovalsPage() {
  const { data, isPending, isError, error, refetch } = useQuery<MyApprovalsResponse>({
    queryKey: MY_APPROVALS_KEY,
    queryFn: async () => {
      const res = await fetch('/api/workflow/my-approvals');
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to load approvals');
      }
      const json = (await res.json()) as MyApprovalsResponse;
      if (!json.success) throw new Error(json.error || 'Failed to load approvals');
      return json;
    },
    refetchInterval: 30_000,
    refetchOnWindowFocus: false,
  });

  const items = useMemo(() => data?.data ?? [], [data]);
  const groups = useMemo(() => groupByObjectType(items), [items]);
  const totalPending = items.length;

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Workflow"
        title="My Approvals"
        description="Requests awaiting your decision"
        actions={
          totalPending > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--status-warning-bg)] px-3 py-1 text-xs font-semibold text-[var(--status-warning-fg)]">
              <span aria-hidden className="size-2 rounded-full bg-current" />
              {totalPending} pending
            </span>
          ) : undefined
        }
      />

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

      {isPending ? (
        <div className="space-y-6" aria-hidden>
          {[0, 1].map((g) => (
            // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- skeleton placeholders
            <section key={g} className="space-y-3">
              <div className="h-3 w-32 animate-pulse rounded bg-neutral-100" />
              <div className="grid gap-3 lg:grid-cols-2">
                {[0, 1].map((i) => (
                  // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- skeleton placeholders
                  <div key={i} className="card space-y-3 p-4">
                    <div className="h-4 w-24 animate-pulse rounded bg-neutral-100" />
                    <div className="h-3 w-40 animate-pulse rounded bg-neutral-100" />
                    <div className="h-8 w-32 animate-pulse rounded bg-neutral-100" />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          tone="success"
          icon={
            <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
          }
          title="You're all caught up"
          description="Nothing is waiting on your approval right now."
        />
      ) : (
        <div className="space-y-7">
          {groups.map((group) => (
            <section key={group.objectType} aria-labelledby={`group-${group.objectType}`}>
              <div className="mb-3 flex items-baseline gap-2">
                <h2
                  id={`group-${group.objectType}`}
                  className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500"
                >
                  {group.label}
                </h2>
                <span className="text-[11px] font-medium text-neutral-400">
                  {group.items.length}
                </span>
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                {group.items.map((item) => (
                  <ApprovalQueueCard key={item.instanceId} item={item} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
