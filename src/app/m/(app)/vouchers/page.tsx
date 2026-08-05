'use client';

import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import VoucherRow from '@/components/mobile/VoucherRow';
import MobileFilterChip from '@/components/mobile/MobileFilterChip';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import StatTile from '@/components/mobile/StatTile';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import type { VoucherDto } from '@/lib/mobile/types';

// ── Filter config — mirrors native VoucherType / VoucherStatus enums ──────────

type TypeFilter = 'ALL' | 'RECOVERY' | 'EXCHANGE';
type StatusFilter = 'ALL' | 'ISSUED' | 'SENT' | 'REDEEMED' | 'VOID';

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'RECOVERY', label: 'Recovery' },
  { value: 'EXCHANGE', label: 'Exchange' },
];

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'ISSUED', label: 'Issued' },
  { value: 'SENT', label: 'Sent' },
  { value: 'REDEEMED', label: 'Redeemed' },
  { value: 'VOID', label: 'Void' },
];

// ── Helpers ────────────────────────────────────────────────────────────────────

function isSameDay(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function buildQueryString(type: TypeFilter, status: StatusFilter): string {
  const params = new URLSearchParams({ limit: '50' });
  if (type !== 'ALL') params.set('type', type);
  if (status !== 'ALL') params.set('status', status);
  return params.toString();
}

// ── Page ───────────────────────────────────────────────────────────────────────

/**
 * Vouchers list screen — mobile-web console.
 *
 * Mirrors native VouchersScreen.kt exactly:
 *  - "Issued today" / "Redeemed today" stat cards (computed client-side)
 *  - Type filter chips: ALL / RECOVERY / EXCHANGE  (with counts)
 *  - Status filter chips: ALL / ISSUED / SENT / REDEEMED / VOID
 *  - VoucherRow cards with Send / Redeem / Void (ReasonDialog) actions
 */
export default function VouchersPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();

  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  // Row-action failures surface inline above the list (toasts are retired).
  const [rowError, setRowError] = useState<string | null>(null);

  // Build a stable query key that changes when filters change.
  const queryKey = useMemo(
    () => ['mobile-vouchers', typeFilter, statusFilter] as const,
    [typeFilter, statusFilter],
  );

  const {
    data: vouchers,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery<VoucherDto[], Error>({
    queryKey,
    queryFn: ({ signal }) =>
      mobileApi.get<VoucherDto[]>(
        `/api/mobile/vouchers?${buildQueryString(typeFilter, statusFilter)}`,
        signal,
      ),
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

  // ── Derived stats (computed from the current payload) ──────────────────────
  const issuedToday = useMemo(
    () => (vouchers ?? []).filter((v) => isSameDay(v.issuedAt)).length,
    [vouchers],
  );
  const redeemedToday = useMemo(
    () => (vouchers ?? []).filter((v) => isSameDay(v.redeemedAt)).length,
    [vouchers],
  );

  // Type counts — computed from current result set (after status filter applied
  // by the API).  Mirrors VouchersViewModel.State.countAll / countRecovery /
  // countExchange but computed in the same pass so they stay in sync with the
  // API-filtered list.
  const countAll = vouchers?.length ?? 0;
  const countRecovery = useMemo(
    () => (vouchers ?? []).filter((v) => v.type.toUpperCase() === 'RECOVERY').length,
    [vouchers],
  );
  const countExchange = useMemo(
    () => (vouchers ?? []).filter((v) => v.type.toUpperCase() === 'EXCHANGE').length,
    [vouchers],
  );

  // 401 → bounce to login (after all hooks have run, to satisfy Rules of Hooks)
  if (isError && error instanceof MobileApiError && error.status === 401) {
    handleLogout();
    return null;
  }

  return (
    <div className="flex flex-1 flex-col">
      {/* ── Header ──────────────────────────────────────────────────────── */}
      <MobileHeader
        title="Vouchers"
        actions={
          <>
            <MobileHeaderAction
              onClick={handleRefresh}
              disabled={isFetching}
              label="Refresh vouchers"
            >
              <RefreshIcon spinning={isFetching && !isLoading} />
            </MobileHeaderAction>
            <MobileHeaderAction onClick={handleLogout} label="Sign out">
              <LogoutIcon />
            </MobileHeaderAction>
          </>
        }
      />

      {/* Revalidation stripe */}
      {isFetching && !isLoading && (
        <div aria-hidden className="h-0.5 w-full overflow-hidden bg-[var(--color-warm-border)]">
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)]" />
        </div>
      )}

      {/* ── Body ─────────────────────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        {/* Stats row */}
        <div className="grid grid-cols-2 gap-3 px-4 py-3">
          <StatTile label="Issued today" value={issuedToday} />
          <StatTile label="Redeemed today" value={redeemedToday} />
        </div>

        {/* Type filter chips */}
        <FilterRow
          label="Type"
          items={TYPE_FILTERS.map((f) => ({
            ...f,
            count:
              f.value === 'ALL'
                ? countAll
                : f.value === 'RECOVERY'
                  ? countRecovery
                  : countExchange,
          }))}
          selected={typeFilter}
          onSelect={(v) => setTypeFilter(v as TypeFilter)}
        />

        {/* Status filter chips */}
        <FilterRow
          label="Status"
          items={STATUS_FILTERS.map((f) => ({ ...f, count: undefined }))}
          selected={statusFilter}
          onSelect={(v) => setStatusFilter(v as StatusFilter)}
          hideCount
        />

        {/* Row-action error — sits directly above the list it came from. */}
        {rowError && (
          <p
            role="alert"
            className="mx-4 mb-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {rowError}
          </p>
        )}

        {/* Content */}
        {isLoading ? (
          <div className="flex flex-1 items-center justify-center py-20">
            <Spinner size="lg" />
          </div>
        ) : isError ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <EmptyState
              tone="error"
              title="Could not load vouchers"
              description={error.message}
              action={
                <Button variant="command" size="sm" onClick={handleRefresh}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : !vouchers || vouchers.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
            <EmptyState
              title="No vouchers"
              description="No vouchers match the current filters."
              action={
                <Button variant="command" size="sm" onClick={handleRefresh}>
                  Refresh
                </Button>
              }
            />
          </div>
        ) : (
          <ul className="flex flex-col gap-3 px-4 pb-6 pt-1">
            {vouchers.map((v) => (
              <li key={v.id}>
                <VoucherRow
                  voucher={v}
                  queryKey={queryKey}
                  onError={(msg) => setRowError(msg)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────────

interface FilterItem {
  value: string;
  label: string;
  count?: number;
}

function FilterRow({
  items,
  selected,
  onSelect,
  hideCount = false,
}: {
  label: string;
  items: FilterItem[];
  selected: string;
  onSelect: (value: string) => void;
  hideCount?: boolean;
}) {
  return (
    <div className="scrollbar-none flex gap-2 overflow-x-auto px-4 py-2">
      {items.map((item) => (
        <MobileFilterChip
          key={item.value}
          label={item.label}
          count={hideCount ? undefined : item.count}
          selected={selected === item.value}
          onClick={() => onSelect(item.value)}
        />
      ))}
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
