'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import ChargeRow from '@/components/mobile/ChargeRow';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { cn } from '@/lib/utils';
import type { CustomerChargeDto } from '@/lib/mobile/types';

// ── Filter tabs (match native Android CustomerChargesScreen exactly) ──────────

type StatusFilter = 'ALL' | 'DRAFT' | 'SENT' | 'PAID' | 'WAIVED';

const FILTER_TABS: { value: StatusFilter; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'SENT', label: 'Sent' },
  { value: 'PAID', label: 'Paid' },
  { value: 'WAIVED', label: 'Waived' },
];

// ── Query key factory ─────────────────────────────────────────────────────────

function chargesQueryKey(status: StatusFilter) {
  return ['mobile-charges', status] as const;
}

// The query key used by ChargeRow mutations to invalidate the correct cache
// entry after an action succeeds.
const ROW_QUERY_KEY: unknown[] = [...chargesQueryKey('ALL')];

// ── Page ──────────────────────────────────────────────────────────────────────

/**
 * Customer Charges list screen — mobile-web console.
 *
 * Mirrors the native Android CustomerChargesScreen:
 *  - "Customer Charges" header with refresh action
 *  - 2×2 stat cards: Draft / Sent / Paid / Waived (counts from current data,
 *    no fake trend percentages — the backend doesn't expose them yet)
 *  - Status filter chips: ALL, DRAFT, SENT, PAID, WAIVED
 *  - Scrollable list of ChargeRow cards (loading / error / empty states)
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function CustomerChargesPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  // Fetch all charges once; filter client-side (same as the Android ViewModel).
  // We always fetch without a status param so counts across all buckets are
  // available for the stat cards regardless of the active filter chip.
  const {
    data: allCharges,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery<CustomerChargeDto[], Error>({
    queryKey: chargesQueryKey('ALL'),
    queryFn: ({ signal }) =>
      mobileApi.get<CustomerChargeDto[]>(
        '/api/mobile/customer-charges?limit=50',
        signal,
      ),
    staleTime: 30_000,
    retry: (count, err) => {
      if (err instanceof MobileApiError && err.status === 401) return false;
      return count < 2;
    },
  });

  const handleRefresh = useCallback(() => {
    void refetch();
  }, [refetch]);

  const handleLogout = useCallback(() => {
    logout();
    router.replace('/m/login');
  }, [logout, router]);

  // 401 → bounce to login
  if (isError && error instanceof MobileApiError && error.status === 401) {
    handleLogout();
    return null;
  }

  // ── Derived counts (computed from full list) ────────────────────────────

  const draftCount = allCharges?.filter((c) => c.status === 'DRAFT').length ?? 0;
  const sentCount = allCharges?.filter((c) => c.status === 'SENT').length ?? 0;
  const paidCount = allCharges?.filter((c) => c.status === 'PAID').length ?? 0;
  const waivedCount = allCharges?.filter((c) => c.status === 'WAIVED').length ?? 0;
  const totalCount = allCharges?.length ?? 0;

  // ── Filtered list ───────────────────────────────────────────────────────

  const visibleCharges =
    statusFilter === 'ALL'
      ? (allCharges ?? [])
      : (allCharges ?? []).filter((c) => c.status === statusFilter);

  // Count per filter tab for the chip label.
  const countFor = (f: StatusFilter) => {
    if (!allCharges) return 0;
    if (f === 'ALL') return totalCount;
    return allCharges.filter((c) => c.status === f).length;
  };

  return (
    <div className="flex flex-1 flex-col">
      {/* ── Header ───────────────────────────────────────────────────────── */}
      <MobileHeader
        title="Customer Charges"
        subtitle={sentCount > 0 ? `${sentCount} awaiting payment` : undefined}
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRefresh}
              disabled={isFetching}
              aria-label="Refresh charges"
            >
              <RefreshIcon spinning={isFetching && !isLoading} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              aria-label="Sign out"
            >
              <LogoutIcon />
            </Button>
          </>
        }
      />

      {/* ── Revalidation stripe ──────────────────────────────────────────── */}
      {isFetching && !isLoading && (
        <div
          aria-hidden
          className="h-0.5 w-full overflow-hidden bg-[var(--color-warm-border)]"
        >
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)]" />
        </div>
      )}

      {/* ── Body ─────────────────────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        {isLoading ? (
          <div className="flex flex-1 items-center justify-center py-20">
            <Spinner size="lg" />
          </div>
        ) : isError ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <EmptyState
              tone="error"
              title="Could not load charges"
              description={error.message}
              action={
                <Button variant="command" size="sm" onClick={handleRefresh}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : (
          <>
            {/* ── Stat cards (2×2 grid) ─────────────────────────────────── */}
            <div className="grid grid-cols-2 gap-3 px-4 pt-3 pb-1">
              <StatCard label="Draft" value={draftCount} />
              <StatCard label="Sent" value={sentCount} />
              <StatCard label="Paid" value={paidCount} />
              <StatCard label="Waived" value={waivedCount} />
            </div>

            {/* ── Filter chips ──────────────────────────────────────────── */}
            <div className="scrollbar-none flex gap-2 overflow-x-auto px-4 py-2">
              {FILTER_TABS.map(({ value, label }) => (
                <FilterChip
                  key={value}
                  label={`${label} (${countFor(value)})`}
                  active={statusFilter === value}
                  onClick={() => setStatusFilter(value)}
                />
              ))}
            </div>

            {/* ── List ─────────────────────────────────────────────────── */}
            {visibleCharges.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
                <EmptyState
                  title="No charges"
                  description={
                    statusFilter === 'ALL'
                      ? 'No customer charges yet.'
                      : `No ${statusFilter.toLowerCase()} charges.`
                  }
                  action={
                    <Button variant="command" size="sm" onClick={handleRefresh}>
                      Refresh
                    </Button>
                  }
                />
              </div>
            ) : (
              <ul className="flex flex-col gap-3 px-4 pb-4 pt-1">
                {visibleCharges.map((charge) => (
                  <li key={charge.id}>
                    <ChargeRow
                      charge={charge}
                      queryKey={ROW_QUERY_KEY}
                    />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ── Internal sub-components ───────────────────────────────────────────────────

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="card flex flex-col gap-0.5 py-3">
      <span className="text-2xl font-semibold tabular-nums text-[var(--color-charcoal)]">
        {value}
      </span>
      <span className="text-xs font-medium text-neutral-500">{label}</span>
    </div>
  );
}

function FilterChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex min-h-[40px] shrink-0 items-center rounded-full border px-3 text-xs font-medium transition-colors',
        active
          ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]'
          : 'border-[var(--color-warm-border)] bg-white text-neutral-600 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)]',
      )}
    >
      {label}
    </button>
  );
}

// ── Icon helpers ──────────────────────────────────────────────────────────────

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      className={cn('size-5', spinning && 'animate-spin')}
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
