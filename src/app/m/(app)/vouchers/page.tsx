'use client';

import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import Link from 'next/link';
import SegmentedTabs from '@/components/mobile/kit/SegmentedTabs';
import SyncIndicator from '@/components/mobile/kit/SyncIndicator';
import Select from '@/components/ui/Select';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import RefreshIcon from '@/components/mobile/RefreshIcon';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import type { VoucherDto } from '@/lib/mobile/types';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import VoucherListBody from './_components/VoucherListBody';

// ── Filter config — mirrors native VoucherType / VoucherStatus enums ──────────

type TypeFilter = 'ALL' | 'RECOVERY' | 'EXCHANGE';
type StatusFilter = 'ALL' | 'ISSUED' | 'SENT' | 'REDEEMED' | 'VOID';

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: 'ALL', label: 'All types' },
  { value: 'RECOVERY', label: 'Recovery' },
  { value: 'EXCHANGE', label: 'Exchange' },
];

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'ALL', label: 'All statuses' },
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
 * Recovery & exchange vouchers — the customer entitlements an SRT issues,
 * sends and redeems (signed vehicle documents live in Vehicle Vouchers).
 *
 *  - One line for today (issued / redeemed, from the current list)
 *  - Type as the segmented control (counts from the API-filtered list);
 *    status as one select — both still filter on the server as before
 *  - VoucherRow cards with Send / Redeem / Void (ReasonDialog) actions and an
 *    Issued → Sent → Redeemed history line
 */
export default function VouchersPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();
  const { online } = useOfflineQueue();

  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  // Row-action failures surface inline above the list (toasts are retired).
  const [rowError, setRowError] = useState<string | null>(null);

  // Build a stable query key that changes when filters change.
  const queryKey = useMemo(
    () => ['mobile-vouchers', typeFilter, statusFilter] as const,
    [typeFilter, statusFilter],
  );

  const { data: vouchers, isLoading, isFetching, isError, error, refetch, dataUpdatedAt } = useQuery<VoucherDto[], Error>({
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

  // ── Derived (from the current, API-filtered payload) ────────────────────────
  const today = useMemo(() => {
    const list = vouchers ?? [];
    return {
      issued: list.filter((v) => isSameDay(v.issuedAt)).length,
      redeemed: list.filter((v) => isSameDay(v.redeemedAt)).length,
    };
  }, [vouchers]);
  const typeOptions = useMemo(() => {
    const list = vouchers ?? [];
    const count = (t: TypeFilter) => (t === 'ALL' ? list.length : list.filter((v) => v.type.toUpperCase() === t).length);
    return TYPE_FILTERS.map((f) => ({ value: f.value, label: vouchers ? `${f.label} · ${count(f.value)}` : f.label }));
  }, [vouchers]);

  // 401 → bounce to login (after all hooks have run, to satisfy Rules of Hooks)
  if (isError && error instanceof MobileApiError && error.status === 401) {
    handleLogout();
    return null;
  }

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="Vouchers"
        actions={
          <>
            <MobileHeaderAction onClick={handleRefresh} disabled={isFetching} label="Refresh vouchers">
              <RefreshIcon spinning={isFetching && !isLoading} />
            </MobileHeaderAction>
            <MobileHeaderAction onClick={handleLogout} label="Sign out">
              <LogoutIcon />
            </MobileHeaderAction>
          </>
        }
      />

      <VouchersToolbar
        today={today}
        typeOptions={typeOptions}
        typeFilter={typeFilter}
        statusFilter={statusFilter}
        rowError={rowError}
        onType={setTypeFilter}
        onStatus={setStatusFilter}
      />

      <VoucherListBody
        vouchers={vouchers}
        isLoading={isLoading}
        isError={isError}
        errorMessage={error?.message}
        online={online}
        dataUpdatedAt={dataUpdatedAt}
        filtered={typeFilter !== 'ALL' || statusFilter !== 'ALL'}
        queryKey={queryKey}
        onRetry={handleRefresh}
        onRowError={setRowError}
      />
    </div>
  );
}

interface VouchersToolbarProps {
  today: { issued: number; redeemed: number };
  typeOptions: { value: TypeFilter; label: string }[];
  typeFilter: TypeFilter;
  statusFilter: StatusFilter;
  rowError: string | null;
  onType: (t: TypeFilter) => void;
  onStatus: (s: StatusFilter) => void;
}

/** Today line + sync state, where signed forms live, type tabs, status select, row errors. */
function VouchersToolbar({ today, typeOptions, typeFilter, statusFilter, rowError, onType, onStatus }: VouchersToolbarProps) {
  return (
    <div className="flex flex-col gap-3 px-4 pb-3 pt-3">
      <div className="flex items-center justify-between gap-3">
        <p className="m-0 text-mobile-support text-neutral-600">
          Today: <span className="font-semibold tabular-nums text-charcoal">{today.issued}</span> issued ·{' '}
          <span className="font-semibold tabular-nums text-charcoal">{today.redeemed}</span> redeemed
        </p>
        <SyncIndicator />
      </div>
      <p className="m-0 text-mobile-support text-neutral-600">
        Recovery and exchange vouchers owed to customers. Signed rental and exchange forms are in{' '}
        <Link href="/m/voucher-forms" className="interactive font-semibold text-[var(--color-primary-accessible)] underline underline-offset-2">
          Vehicle Vouchers
        </Link>
        .
      </p>
      <SegmentedTabs options={typeOptions} value={typeFilter} onChange={onType} label="Voucher type" />
      <Select
        label="Status"
        selectSize="lg"
        options={STATUS_FILTERS}
        value={statusFilter}
        onChange={(e) => onStatus(e.target.value as StatusFilter)}
      />
      {rowError && (
        <p role="alert" className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]">
          {rowError}
        </p>
      )}
    </div>
  );
}

// ── Icon helpers ──────────────────────────────────────────────────────────────

function LogoutIcon() {
  return (
    <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
      />
    </svg>
  );
}
