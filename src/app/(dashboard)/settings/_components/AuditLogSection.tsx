'use client';

import { Suspense, useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import SettingsSection from '@/components/settings/SettingsSection';
import Pagination from '@/components/ui/Pagination';
import { fmtCount } from '@/lib/format/number';
import { ErrorBanner } from './skeletons';
import AuditFilterBar, {
  type AuditFilterState,
  type AuditModuleCount,
} from './audit/AuditFilterBar';
import AuditLogList, { ListSkeleton } from './audit/AuditLogList';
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

      <AuditLogList
        errorMsg={errorMsg}
        showSkeleton={showSkeleton}
        events={events}
        hasFilters={hasFilters}
      />

      <Pagination
        page={page}
        pageCount={meta.totalPages}
        total={meta.total}
        pageSize={PAGE_SIZE}
        label="entries"
        onPage={(next) => commit({ page: next })}
      />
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
      description="Every data change, grouped by the edit that produced it. Expand an entry to see each field's before and after."
      actions={
        <span className="text-xs text-neutral-400">
          {total === undefined ? '— entries' : fmtCount(total, 'entry', 'entries')}
        </span>
      }
    >
      {filterBar}
      {children}
    </SettingsSection>
  );
}
