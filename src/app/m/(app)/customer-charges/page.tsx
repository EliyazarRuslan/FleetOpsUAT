'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import ChargeRow from '@/components/mobile/ChargeRow';
import SegmentedTabs from '@/components/mobile/kit/SegmentedTabs';
import SyncIndicator from '@/components/mobile/kit/SyncIndicator';
import MobileEmptyState from '@/components/mobile/kit/MobileEmptyState';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import RefreshIcon from '@/components/mobile/RefreshIcon';
import Spinner from '@/components/ui/spinner';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { listState } from '@/lib/mobile/listState';
import type { CustomerChargeDto } from '@/lib/mobile/types';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { CHARGE_EMPTY, chargeFilterOptions, filterCharges, type ChargeFilter } from './_lib/chargeFilters';

// The query key used by ChargeRow mutations to invalidate the correct cache
// entry after an action succeeds (the list is fetched once, filtered here).
const CHARGES_QUERY_KEY = ['mobile-charges', 'ALL'] as const;
const ROW_QUERY_KEY: unknown[] = [...CHARGES_QUERY_KEY];

// ── Page ──────────────────────────────────────────────────────────────────────

/**
 * Customer Charges list screen — mobile-web console.
 *
 *  - "Customer Charges" header with refresh action
 *  - One segmented control: To action (draft / sent / disputed) · Settled
 *    (paid / waived) · All — filtered client-side over the one fetch
 *  - ChargeRow cards: amount and status first; Send / Mark paid / Waive /
 *    Dispute stay explicit buttons, server-gated as before
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function CustomerChargesPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();
  const [filter, setFilter] = useState<ChargeFilter>('open');
  const { online } = useOfflineQueue();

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
    dataUpdatedAt,
  } = useQuery<CustomerChargeDto[], Error>({
    queryKey: CHARGES_QUERY_KEY,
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

  const sentCount = (allCharges ?? []).filter((c) => c.status === 'SENT').length;
  const visibleCharges = filterCharges(allCharges ?? [], filter);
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
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)] motion-reduce:animate-none" />
        </div>
      )}

      <div className="flex flex-col gap-3 px-4 pb-3 pt-3">
        <div className="flex items-center justify-end">
          <SyncIndicator />
        </div>
        <SegmentedTabs options={chargeFilterOptions(allCharges)} value={filter} onChange={setFilter} label="Charge status" />
      </div>

      <ChargesBody
        state={listState({ isLoading, isError, online, count: visibleCharges.length })}
        charges={visibleCharges}
        filter={filter}
        errorMessage={error?.message}
        checkedAt={dataUpdatedAt}
        onRefresh={handleRefresh}
      />
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

interface ChargesBodyProps {
  state: ReturnType<typeof listState>;
  charges: CustomerChargeDto[];
  filter: ChargeFilter;
  errorMessage?: string;
  checkedAt: number;
  onRefresh: () => void;
}

/** The filtered list, or an honest loading / error / offline / empty state. */
function ChargesBody({ state, charges, filter, errorMessage, checkedAt, onRefresh }: ChargesBodyProps) {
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
        {charges.map((charge) => (
          <li key={charge.id}>
            <ChargeRow charge={charge} queryKey={ROW_QUERY_KEY} />
          </li>
        ))}
      </ul>
    );
  }
  const copy =
    state === 'error'
      ? { title: "Couldn't load charges", description: errorMessage ?? 'Check your signal and try again.' }
      : state === 'offline-empty'
        ? { title: "You're offline", description: 'Charges can be checked once you are back online.' }
        : CHARGE_EMPTY[filter];
  return (
    <MobileEmptyState
      tone={state === 'error' ? 'error' : 'neutral'}
      title={copy.title}
      description={copy.description}
      checkedAt={checkedAt || null}
      action={
        <Button variant="command" size="lg" className="text-mobile-body" onClick={onRefresh}>
          {state === 'error' ? 'Try again' : 'Refresh'}
        </Button>
      }
    />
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
