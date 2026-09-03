'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import ChargeRow from '@/components/mobile/ChargeRow';
import MobileFilterChip from '@/components/mobile/MobileFilterChip';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import RefreshIcon from '@/components/mobile/RefreshIcon';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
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

// ── Derived list state ────────────────────────────────────────────────────────

interface ChargeBuckets {
  sentCount: number;
  visibleCharges: CustomerChargeDto[];
  /** Count per filter tab for the chip label. */
  countFor: (f: StatusFilter) => number;
}

/** Client-side filtering over the full list (same as the Android ViewModel). */
function bucketCharges(
  allCharges: CustomerChargeDto[] | undefined,
  statusFilter: StatusFilter,
): ChargeBuckets {
  const charges = allCharges ?? [];
  const sentCount = charges.filter((c) => c.status === 'SENT').length;
  const visibleCharges =
    statusFilter === 'ALL' ? charges : charges.filter((c) => c.status === statusFilter);
  const countFor = (f: StatusFilter) => {
    if (!allCharges) return 0;
    if (f === 'ALL') return allCharges.length;
    return allCharges.filter((c) => c.status === f).length;
  };
  return { sentCount, visibleCharges, countFor };
}

// ── Page ──────────────────────────────────────────────────────────────────────

/**
 * Customer Charges list screen — mobile-web console.
 *
 * Mirrors the native Android CustomerChargesScreen:
 *  - "Customer Charges" header with refresh action
 *  - Status filter chips carrying the per-bucket counts:
 *    ALL, DRAFT, SENT, PAID, WAIVED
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

  const { sentCount, visibleCharges, countFor } = bucketCharges(allCharges, statusFilter);
  const revalidating = isFetching && !isLoading;

  return (
    <div className="flex flex-1 flex-col">
      {/* ── Header ───────────────────────────────────────────────────────── */}
      <MobileHeader
        title="Customer Charges"
        subtitle={sentCount > 0 ? `${sentCount} awaiting payment` : undefined}
        actions={
          <>
            <MobileHeaderAction
              onClick={handleRefresh}
              disabled={isFetching}
              label="Refresh charges"
            >
              <RefreshIcon spinning={revalidating} />
            </MobileHeaderAction>
            <MobileHeaderAction onClick={handleLogout} label="Sign out">
              <LogoutIcon />
            </MobileHeaderAction>
          </>
        }
      />

      {/* ── Revalidation stripe ──────────────────────────────────────────── */}
      {revalidating && (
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
          <ChargesList
            visibleCharges={visibleCharges}
            statusFilter={statusFilter}
            countFor={countFor}
            onFilter={setStatusFilter}
            onRefresh={handleRefresh}
          />
        )}
      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

/** Filter chips (carrying per-bucket counts) + the filtered list or its empty state. */
function ChargesList({
  visibleCharges,
  statusFilter,
  countFor,
  onFilter,
  onRefresh,
}: {
  visibleCharges: CustomerChargeDto[];
  statusFilter: StatusFilter;
  countFor: (f: StatusFilter) => number;
  onFilter: (f: StatusFilter) => void;
  onRefresh: () => void;
}) {
  return (
    <>
      {/* ── Filter chips — they already carry the per-bucket counts,
             so no separate stat grid above them. ─────────────────── */}
      <div className="scrollbar-none flex gap-2 overflow-x-auto px-4 py-2">
        {FILTER_TABS.map(({ value, label }) => (
          <MobileFilterChip
            key={value}
            label={label}
            count={countFor(value)}
            selected={statusFilter === value}
            onClick={() => onFilter(value)}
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
              <Button variant="command" size="sm" onClick={onRefresh}>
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
  );
}

// ── Icon helpers ──────────────────────────────────────────────────────────────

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
