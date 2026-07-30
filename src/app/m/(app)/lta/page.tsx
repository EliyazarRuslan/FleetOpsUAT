'use client';

import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { cn } from '@/lib/utils';
import {
  STATUS_TONE,
  daysLeftTone,
  daysLeftLabel,
  type LtaInspection,
  type LtaListResponse,
} from '@/app/(dashboard)/lta-inspections/_components/types';

// ── Filter buckets ────────────────────────────────────────────────────────────

type DueFilter = 'OVERDUE' | 'SOON' | 'ALL';

const FILTER_TABS: { value: DueFilter; label: string }[] = [
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'SOON', label: 'Due Soon' },
  { value: 'ALL', label: 'All' },
];

const DUE_WINDOW_DAYS = 14;

function fmtDate(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-SG', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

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
  const [filter, setFilter] = useState<DueFilter>('OVERDUE');

  const {
    data,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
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

  const rows = useMemo(() => data ?? [], [data]);

  const counts = useMemo<Record<DueFilter, number>>(() => {
    let overdue = 0;
    let soon = 0;
    for (const r of rows) {
      if (r.daysLeft != null) {
        if (r.daysLeft < 0) overdue += 1;
        else if (r.daysLeft < DUE_WINDOW_DAYS) soon += 1;
      }
    }
    return { OVERDUE: overdue, SOON: soon, ALL: rows.length };
  }, [rows]);

  const visible = useMemo(() => {
    const sorted = [...rows].sort((a, b) => {
      const da = a.daysLeft ?? Number.POSITIVE_INFINITY;
      const db = b.daysLeft ?? Number.POSITIVE_INFINITY;
      return da - db;
    });
    if (filter === 'ALL') return sorted;
    if (filter === 'OVERDUE') return sorted.filter((r) => r.daysLeft != null && r.daysLeft < 0);
    return sorted.filter((r) => r.daysLeft != null && r.daysLeft >= 0 && r.daysLeft < DUE_WINDOW_DAYS);
  }, [rows, filter]);

  // 401 → bounce to login (after hooks so hook order stays stable)
  if (isError && (error as { status?: number }).status === 401) {
    handleLogout();
    return null;
  }

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="LTA Inspections"
        subtitle={counts.OVERDUE > 0 ? `${counts.OVERDUE} overdue` : undefined}
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRefresh}
              disabled={isFetching}
              aria-label="Refresh inspections"
            >
              <RefreshIcon spinning={isFetching && !isLoading} />
            </Button>
            <Button variant="ghost" size="sm" onClick={handleLogout} aria-label="Sign out">
              <LogoutIcon />
            </Button>
          </>
        }
      />

      {isFetching && !isLoading && (
        <div aria-hidden className="h-0.5 w-full overflow-hidden bg-[var(--color-warm-border)]">
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)]" />
        </div>
      )}

      <div className="flex flex-1 flex-col overflow-y-auto">
        {isLoading ? (
          <div className="flex flex-1 items-center justify-center py-20">
            <Spinner size="lg" />
          </div>
        ) : isError ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <EmptyState
              tone="error"
              title="Could not load inspections"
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
            <div className="scrollbar-none flex gap-2 overflow-x-auto px-4 py-2">
              {FILTER_TABS.map(({ value, label }) => (
                <FilterChip
                  key={value}
                  label={`${label} (${counts[value]})`}
                  active={filter === value}
                  onClick={() => setFilter(value)}
                />
              ))}
            </div>

            {visible.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
                <EmptyState
                  title="Nothing here"
                  description={
                    filter === 'OVERDUE'
                      ? 'No overdue inspections.'
                      : filter === 'SOON'
                        ? `No inspections due within ${DUE_WINDOW_DAYS} days.`
                        : 'No LTA inspections to show.'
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
                {visible.map((row) => (
                  <li key={row.id}>
                    <InspectionCard row={row} />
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

// ── Sub-components ──────────────────────────────────────────────────────────────

function InspectionCard({ row }: { row: LtaInspection }) {
  const tone = STATUS_TONE[row.status] ?? 'bg-neutral-50 text-neutral-700 border-neutral-200';
  return (
    <div className="card flex flex-col gap-2 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-[var(--color-charcoal)]">{row.vehicleNumber}</p>
          {row.model && <p className="truncate text-xs text-neutral-400">{row.model}</p>}
        </div>
        <span className={cn('shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold', tone)}>
          {row.status || '—'}
        </span>
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-neutral-500">Due {fmtDate(row.inspectionDueDate)}</span>
        <span className={cn('tabular-nums', daysLeftTone(row.daysLeft))}>
          {daysLeftLabel(row.daysLeft)}
        </span>
      </div>
      {row.remarks && (
        <p className="line-clamp-2 text-xs text-neutral-500">{row.remarks}</p>
      )}
    </div>
  );
}

function FilterChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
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
