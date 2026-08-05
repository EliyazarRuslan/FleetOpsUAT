'use client';

import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import RecoveryRow, { type RecoveryListItem } from '@/components/mobile/RecoveryRow';
import MobileFilterChip from '@/components/mobile/MobileFilterChip';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';

// ── Urgency filter buckets (mirrors Android RecoveryUrgency enum) ─────────────

type UrgencyFilter = 'URGENT' | 'OPEN' | 'RESOLVED';

const FILTER_LABELS: { value: UrgencyFilter; label: string }[] = [
  { value: 'URGENT', label: 'Urgent' },
  { value: 'OPEN', label: 'Open' },
  { value: 'RESOLVED', label: 'Resolved' },
];

/** Derive the urgency bucket from a recovery — matches Android RecoveryMappers.kt */
function resolveUrgency(r: RecoveryListItem): UrgencyFilter {
  if (r.status?.toUpperCase() === 'RESOLVED') return 'RESOLVED';
  if (r.urgency?.toUpperCase() === 'URGENT') return 'URGENT';
  return 'OPEN';
}

/**
 * Recoveries list screen — mobile-web console.
 *
 * Mirrors the native Android RecoveriesScreen:
 *  - TopAppBar "Recoveries" + Refresh action
 *  - Full-width "Report Recovery / Breakdown" CTA → /m/recoveries/new
 *  - Filter chips: Urgent / Open / Resolved (with per-bucket counts)
 *  - Client-side filtering by urgency bucket
 *  - Loading Spinner / Error EmptyState / Empty EmptyState
 *  - Vertically scrollable list of RecoveryRow cards
 *  - Tap → navigate to /m/recoveries/{id}
 */
export default function RecoveriesPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();
  const [filter, setFilter] = useState<UrgencyFilter>('OPEN');

  const {
    data: recoveries,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery<RecoveryListItem[], Error>({
    queryKey: ['mobile-recoveries'],
    queryFn: ({ signal }) =>
      mobileApi.get<RecoveryListItem[]>('/api/mobile/recoveries', signal),
    staleTime: 30_000,
    retry: (count, err) => {
      if (err instanceof MobileApiError && err.status === 401) return false;
      return count < 2;
    },
  });

  const handleRefresh = useCallback(() => { void refetch(); }, [refetch]);

  const handleLogout = useCallback(() => {
    logout();
    router.replace('/m/login');
  }, [logout, router]);

  const handleNewRecovery = useCallback(() => {
    router.push('/m/recoveries/new');
  }, [router]);

  // Per-bucket counts for filter chip labels
  const counts = useMemo<Record<UrgencyFilter, number>>(() => {
    const base: Record<UrgencyFilter, number> = { URGENT: 0, OPEN: 0, RESOLVED: 0 };
    if (!recoveries) return base;
    for (const r of recoveries) {
      base[resolveUrgency(r)] += 1;
    }
    return base;
  }, [recoveries]);

  // Client-side filtered list
  const displayed = useMemo<RecoveryListItem[]>(
    () => (recoveries ?? []).filter((r) => resolveUrgency(r) === filter),
    [recoveries, filter],
  );

  // 401 → redirect to login (after all hooks have run, to satisfy Rules of Hooks)
  if (isError && error instanceof MobileApiError && error.status === 401) {
    handleLogout();
    return null;
  }

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="Recoveries"
        actions={
          <MobileHeaderAction
            onClick={handleRefresh}
            disabled={isFetching}
            label="Refresh recoveries"
          >
            <RefreshIcon spinning={isFetching && !isLoading} />
          </MobileHeaderAction>
        }
      />

      {/* Revalidation stripe (background re-fetch) */}
      {isFetching && !isLoading && (
        <div
          aria-hidden
          className="h-0.5 w-full overflow-hidden bg-[var(--color-warm-border)]"
        >
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)]" />
        </div>
      )}

      {/* Report Recovery / Breakdown CTA */}
      <div className="px-4 pt-3 pb-1">
        <Button
          size="lg"
          className="w-full font-semibold"
          onClick={handleNewRecovery}
          icon={
            <svg
              className="size-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
          }
        >
          Report Recovery / Breakdown
        </Button>
      </div>

      {/* Filter chips row — matches Android FilterRow composable */}
      {!isLoading && !isError && (
        <div
          role="group"
          aria-label="Filter recoveries by urgency"
          className="scrollbar-none flex gap-2 overflow-x-auto border-b border-[var(--color-warm-border)] px-4 py-2"
        >
          {FILTER_LABELS.map(({ value, label }) => (
            <MobileFilterChip
              key={value}
              label={label}
              count={counts[value]}
              selected={filter === value}
              urgent={value === 'URGENT'}
              onClick={() => setFilter(value)}
            />
          ))}
        </div>
      )}

      {/* Body */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        {isLoading ? (
          <div className="flex flex-1 items-center justify-center py-20">
            <Spinner size="lg" />
          </div>
        ) : isError ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
            <EmptyState
              tone="error"
              title="Could not load recoveries"
              description={error.message}
              action={
                <Button variant="command" size="sm" onClick={handleRefresh}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : displayed.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
            <EmptyState
              title="No recoveries"
              description={
                filter === 'URGENT'
                  ? 'No urgent recoveries at the moment.'
                  : filter === 'RESOLVED'
                    ? 'No resolved recoveries.'
                    : 'No open recoveries right now. Tap refresh to check again.'
              }
              action={
                <Button variant="command" size="sm" onClick={handleRefresh}>
                  Refresh
                </Button>
              }
            />
          </div>
        ) : (
          <ul className="flex flex-col gap-3 px-4 py-3">
            {displayed.map((r) => (
              <li key={r.id}>
                <RecoveryRow
                  recovery={r}
                  // Cases replicated from a CRSR/breakdown-lane job open the
                  // Recoveries Form (same form as detailing, CRSR job ref);
                  // legacy cases without a source job keep the detail screen.
                  onClick={() =>
                    router.push(
                      r.sourceJobId
                        ? `/m/assignments/detailing/${r.sourceJobId}`
                        : `/m/recoveries/${r.id}`,
                    )
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ── Icon helpers ──────────────────────────────────────────────────────────────

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      className={`size-5 ${spinning ? 'animate-spin' : ''}`}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
      />
    </svg>
  );
}
