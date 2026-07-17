'use client';

import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import RecoveryRow from '@/components/mobile/RecoveryRow';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { cn } from '@/lib/utils';
import type { RecoveryDto } from '@/lib/mobile/types';

// ── Urgency filter buckets (mirrors Android RecoveryUrgency enum) ─────────────

type UrgencyFilter = 'URGENT' | 'OPEN' | 'RESOLVED';

const FILTER_LABELS: { value: UrgencyFilter; label: string }[] = [
  { value: 'URGENT', label: 'Urgent' },
  { value: 'OPEN', label: 'Open' },
  { value: 'RESOLVED', label: 'Resolved' },
];

/** Derive the urgency bucket from a RecoveryDto — matches Android RecoveryMappers.kt */
function resolveUrgency(r: RecoveryDto): UrgencyFilter {
  if (r.status?.toUpperCase() === 'RESOLVED') return 'RESOLVED';
  if (r.urgency?.toUpperCase() === 'URGENT') return 'URGENT';
  return 'OPEN';
}

/**
 * Recoveries list screen — mobile-web console.
 *
 * Mirrors the native Android RecoveriesScreen:
 *  - TopAppBar "Recoveries" + Refresh action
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
  } = useQuery<RecoveryDto[], Error>({
    queryKey: ['mobile-recoveries'],
    queryFn: ({ signal }) =>
      mobileApi.get<RecoveryDto[]>('/api/mobile/recoveries', signal),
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
  const displayed = useMemo<RecoveryDto[]>(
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
          <Button
            variant="ghost"
            size="sm"
            onClick={handleRefresh}
            disabled={isFetching}
            aria-label="Refresh recoveries"
          >
            <RefreshIcon spinning={isFetching && !isLoading} />
          </Button>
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

      {/* Filter chips row — matches Android FilterRow composable */}
      {!isLoading && !isError && (
        <div
          role="group"
          aria-label="Filter recoveries by urgency"
          className="flex gap-2 overflow-x-auto border-b border-[var(--color-warm-border)] px-4 py-2.5 [scrollbar-width:none]"
        >
          {FILTER_LABELS.map(({ value, label }) => (
            <FilterChip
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
                  onClick={() => router.push(`/m/recoveries/${r.id}`)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ── Filter chip ───────────────────────────────────────────────────────────────

interface FilterChipProps {
  label: string;
  count: number;
  selected: boolean;
  urgent?: boolean;
  onClick: () => void;
}

function FilterChip({ label, count, selected, urgent, onClick }: FilterChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
        selected
          ? urgent
            ? 'border-red-300 bg-red-100 text-red-700'
            : 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
          : 'border-[var(--color-warm-border)] bg-white text-neutral-600 hover:bg-neutral-50',
      )}
      aria-pressed={selected}
    >
      {label}
      <span
        className={cn(
          'rounded-full px-1.5 py-px text-[10px] leading-none',
          selected
            ? urgent
              ? 'bg-red-200/70 text-red-800'
              : 'bg-white/25 text-white'
            : 'bg-neutral-100 text-neutral-500',
        )}
      >
        {count}
      </span>
    </button>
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
