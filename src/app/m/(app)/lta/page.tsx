'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import RefreshIcon from '@/components/mobile/RefreshIcon';
import MobileEmptyState from '@/components/mobile/kit/MobileEmptyState';
import SegmentedTabs from '@/components/mobile/kit/SegmentedTabs';
import Spinner from '@/components/ui/spinner';
import Button from '@/components/ui/Button';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { formatDueDate, relativeDue } from '@/lib/mobile/dueDate';
import { listState, type ListState } from '@/lib/mobile/listState';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import type { LtaInspection, LtaListResponse } from '@/app/(dashboard)/lta-inspections/_components/types';
import { LTA_EMPTY, dueFilterOptions, filterInspections, nextDue, type DueFilter } from './_lib/ltaList';
import InspectionCard from './_components/InspectionCard';

/**
 * Mobile LTA inspections — read-only list so field staff can see which vehicles
 * are upcoming / overdue for inspection. Uses the same web session cookie the
 * mobile login establishes (no separate mobile API). A 401 bounces to login.
 *
 * Nav wiring is intentionally NOT done here (BottomNav owned elsewhere) — the
 * route is reachable directly at /m/lta and wiring is pending.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function MobileLtaPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();
  const [filter, setFilter] = useState<DueFilter>('overdue');
  const { online } = useOfflineQueue();

  const {
    data,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
    dataUpdatedAt,
  } = useQuery<LtaInspection[], Error>({
    queryKey: ['mobile-lta'],
    queryFn: async ({ signal }) => {
      const res = await fetch('/api/lta-inspections', {
        credentials: 'same-origin',
        signal,
      });
      if (res.status === 401) {
        const err = new Error('Session expired') as Error & { status?: number };
        err.status = 401;
        throw err;
      }
      let json: LtaListResponse | null = null;
      try {
        json = (await res.json()) as LtaListResponse;
      } catch {
        json = null;
      }
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `Request failed (HTTP ${res.status})`);
      }
      return json.data;
    },
    staleTime: 30_000,
    retry: (count, err) => {
      if ((err as { status?: number }).status === 401) return false;
      return count < 2;
    },
  });

  const handleRefresh = useCallback(() => { void refetch(); }, [refetch]);

  const handleLogout = useCallback(() => {
    logout();
    router.replace('/m/login');
  }, [logout, router]);

  const rows = data ?? [];
  const visible = filterInspections(rows, filter);
  const overdueCount = filterInspections(rows, 'overdue').length;

  // 401 → bounce to login (after hooks so hook order stays stable)
  if (isError && (error as { status?: number }).status === 401) {
    handleLogout();
    return null;
  }

  const revalidating = isFetching && !isLoading;

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="LTA inspections"
        subtitle={overdueCount > 0 ? `${overdueCount} overdue` : undefined}
        actions={
          <>
            <MobileHeaderAction
              onClick={handleRefresh}
              disabled={isFetching}
              label="Refresh inspections"
            >
              <RefreshIcon spinning={revalidating} />
            </MobileHeaderAction>
            <MobileHeaderAction onClick={handleLogout} label="Sign out">
              <LogoutIcon />
            </MobileHeaderAction>
          </>
        }
      />

      {revalidating && (
        <div aria-hidden className="h-0.5 w-full overflow-hidden bg-[var(--color-warm-border)]">
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)] motion-reduce:animate-none" />
        </div>
      )}

      <div className="flex flex-col gap-3 px-4 pb-3 pt-3">
        <NextDueCard row={nextDue(rows)} />
        <SegmentedTabs options={dueFilterOptions(data)} value={filter} onChange={setFilter} label="Inspection due" />
      </div>

      <InspectionList
        state={listState({ isLoading, isError, online, count: visible.length })}
        visible={visible}
        filter={filter}
        errorMessage={error?.message}
        checkedAt={dataUpdatedAt}
        onFilter={setFilter}
        onRefresh={handleRefresh}
      />
    </div>
  );
}

// ── Sub-components ──────────────────────────────────────────────────────────────

/** The next inspection due (today or later) — the next piece of work. */
function NextDueCard({ row }: { row: LtaInspection | null }) {
  if (!row) return null;
  return (
    <section aria-label="Next inspection due" className="rounded-lg border border-[var(--color-warm-border)] bg-white px-4 py-3">
      <p className="text-mobile-label font-semibold uppercase tracking-label text-neutral-600">Next due</p>
      <p className="text-mobile-body text-charcoal">
        <span className="font-bold tracking-label">{row.vehicleNumber}</span> · {relativeDue(row.daysLeft).label}
      </p>
      <p className="text-mobile-support text-neutral-600">{formatDueDate(row.inspectionDueDate)}</p>
    </section>
  );
}

interface InspectionListProps {
  state: ListState;
  visible: LtaInspection[];
  filter: DueFilter;
  errorMessage?: string;
  checkedAt: number;
  onFilter: (filter: DueFilter) => void;
  onRefresh: () => void;
}

/** The filtered list, or an honest loading / error / offline / empty (success) state. */
function InspectionList({ state, visible, filter, errorMessage, checkedAt, onFilter, onRefresh }: InspectionListProps) {
  if (state === 'loading') {
    return (
      <div className="flex flex-1 items-center justify-center py-20">
        <Spinner size="lg" />
      </div>
    );
  }
  if (state === 'list') {
    return (
      <ul className="m-0 flex list-none flex-col gap-3 md:grid md:grid-cols-2 md:items-start px-4 pb-6 pt-1">
        {visible.map((row) => (
          <li key={row.id}>
            <InspectionCard row={row} />
          </li>
        ))}
      </ul>
    );
  }
  const copy =
    state === 'error'
      ? { title: "Couldn't load inspections", description: errorMessage ?? 'Check your signal and try again.', tone: 'error' as const }
      : state === 'offline-empty'
        ? { title: "You're offline", description: 'Inspections can be checked once you are back online.', tone: 'neutral' as const }
        : LTA_EMPTY[filter];
  return (
    <MobileEmptyState
      tone={copy.tone}
      title={copy.title}
      description={copy.description}
      checkedAt={checkedAt || null}
      secondary={state === 'empty' && filter !== 'all' ? { label: 'Show all inspections', onClick: () => onFilter('all') } : null}
      action={
        <Button variant="command" size="lg" className="text-mobile-body" onClick={onRefresh}>
          {state === 'error' ? 'Try again' : 'Refresh'}
        </Button>
      }
    />
  );
}

function LogoutIcon() {
  return (
    <svg
      className="size-5"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
      />
    </svg>
  );
}
