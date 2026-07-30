'use client';

import { Suspense, useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';
import { ErrorBanner, MobileCardSkeleton, TableRowSkeleton } from './skeletons';
import AuditFilterBar, {
  type AuditFilterState,
  type AuditModuleCount,
} from './audit/AuditFilterBar';
import AuditEventRow from './audit/AuditEventRow';
import { dayKey, formatDayHeading } from './audit/auditLabels';
import { groupAuditEvents, type AuditRow } from './audit/groupEvents';

const PAGE_SIZE = 50;

interface AuditResponse {
  success: boolean;
  data: AuditRow[];
  meta: { total: number; page: number; totalPages: number };
}

/**
 * Settings → Audit Log.
 *
 * Reads its filter state from the URL so a view can be pasted to someone else,
 * which is why the body sits behind a Suspense boundary: `useSearchParams`
 * requires one, and the Settings page that renders this has none of its own.
 */
export default function AuditLogSection() {
  return (
    <Suspense fallback={<AuditLogShell><ListSkeleton /></AuditLogShell>}>
      <AuditLogBody />
    </Suspense>
  );
}

function AuditLogBody() {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();

  const filters: AuditFilterState = useMemo(
    () => ({
      module: searchParams.get('module') ?? '',
      action: searchParams.get('action') ?? '',
      user: searchParams.get('user') ?? '',
      q: searchParams.get('q') ?? '',
      from: searchParams.get('from') ?? '',
      to: searchParams.get('to') ?? '',
    }),
    [searchParams],
  );
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);

  const commit = useCallback(
    (patch: Partial<AuditFilterState & { page: number }>) => {
      const next = new URLSearchParams(searchParams.toString());
      // Keeps the pane identity in the URL alongside the filters.
      next.set('section', 'audit-log');
      for (const [key, value] of Object.entries(patch)) {
        const str = String(value ?? '');
        const isDefault = str === '' || (key === 'page' && str === '1');
        if (isDefault) next.delete(key);
        else next.set(key, str);
      }
      // Any filter change invalidates the current offset.
      if (!('page' in patch)) next.delete('page');
      router.replace(`?${next.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );

  const clear = useCallback(() => {
    router.replace('?section=audit-log', { scroll: false });
  }, [router]);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (page > 1) params.set('page', String(page));
    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
    }
    return params.toString();
  }, [filters, page]);

  const { data, isLoading, isError, error, refetch } = useQuery<AuditResponse>({
    queryKey: ['audit-log', query],
    queryFn: async () => {
      const res = await fetch(`/api/audit?${query}`);
      if (!res.ok) {
        // The route reports rejected filters as { error }, which is worth
        // surfacing verbatim — a bad date range should say so.
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? `Failed to load audit log (${res.status})`);
      }
      return res.json();
    },
  });

  const { data: moduleData } = useQuery<{ success: boolean; data: AuditModuleCount[] }>({
    queryKey: ['audit-modules'],
    queryFn: async () => {
      const res = await fetch('/api/audit/modules');
      if (!res.ok) throw new Error('Failed to load audit modules');
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  const meta = data?.meta ?? { total: 0, page: 1, totalPages: 0 };
  const events = useMemo(() => groupAuditEvents(data?.data ?? []), [data?.data]);
  const errorMsg = isError
    ? error instanceof Error ? error.message : 'Failed to load audit log'
    : null;

  const hasFilters = Object.values(filters).some(Boolean);
  const showSkeleton = isLoading && !data;

  return (
    <AuditLogShell
      total={data ? meta.total : undefined}
      filterBar={
        <AuditFilterBar
          filters={filters}
          modules={moduleData?.data ?? []}
          onChange={commit}
          onClear={clear}
        />
      }
    >
      {errorMsg && <ErrorBanner message={errorMsg} onRetry={() => refetch()} />}

      {errorMsg ? null : showSkeleton ? (
        <ListSkeleton />
      ) : events.length === 0 ? (
        <EmptyState
          title={hasFilters ? 'No activity matches these filters' : 'No activity recorded yet'}
          description={
            hasFilters
              ? 'Widen the date range or clear a filter to see more.'
              : 'Changes will appear here as users edit data.'
          }
        />
      ) : (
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
      )}

      {meta.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-neutral-500">
            {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, meta.total)} of {meta.total.toLocaleString()}
          </p>
          <div className="flex items-center gap-2">
            <PageButton onClick={() => commit({ page: page - 1 })} disabled={page === 1}>
              Prev
            </PageButton>
            <span className="text-xs text-neutral-500">{page}/{meta.totalPages}</span>
            <PageButton
              onClick={() => commit({ page: page + 1 })}
              disabled={page >= meta.totalPages}
            >
              Next
            </PageButton>
          </div>
        </div>
      )}
    </AuditLogShell>
  );
}

function AuditLogShell({
  total,
  filterBar,
  children,
}: {
  total?: number;
  filterBar?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <SettingsSection
      eyebrow="Activity"
      title="Audit Log"
      description="Every data change, grouped by the edit that produced it. Expand an entry to see the field-level diff."
      actions={
        <span className="text-xs text-neutral-400">
          {total === undefined ? '— entries' : `${total.toLocaleString()} entries`}
        </span>
      }
    >
      {filterBar}
      {children}
    </SettingsSection>
  );
}

function PageButton({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="interactive rounded-lg border border-[var(--color-warm-border)] bg-white px-3 py-1 text-xs text-charcoal hover:bg-[var(--color-muted-bg)] disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function ListSkeleton() {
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
