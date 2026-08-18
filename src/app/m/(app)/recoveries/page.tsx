'use client';

import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import RecoveryRow, { type RecoveryListItem } from '@/components/mobile/RecoveryRow';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';

type RecoveryTab = 'active' | 'completed';

/** Query options for the pool (active) or archive (completed) list. */
const listQuery = (completed: boolean) => ({
  queryKey: completed ? (['mobile-recoveries', 'completed'] as const) : (['mobile-recoveries'] as const),
  queryFn: ({ signal }: { signal?: AbortSignal }) =>
    mobileApi.get<RecoveryListItem[]>(
      completed ? '/api/mobile/recoveries?completed=1' : '/api/mobile/recoveries',
      signal,
    ),
  staleTime: 30_000,
  retry: (count: number, err: Error) =>
    !(err instanceof MobileApiError && err.status === 401) && count < 2,
});

const fmtCount = (n: number | null | undefined): string => (n == null ? '—' : String(n));

const TABS: { value: RecoveryTab; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
];

/**
 * Recoveries — mirrors the Jobs (Detailing) screen: stat tiles, an
 * Active/Completed segmented control and a flat card list.
 *
 * Active = every open recovery (shared pool: mine first, then unclaimed —
 * first Accept wins — then jobs other SRTs hold). Completed = RESOLVED cases
 * from the last 60 days. Tap-through: replicated recovery-lane cases open the
 * Recovery Form on the source job; legacy cases open the case detail hub.
 */
export default function RecoveriesPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { logout } = useMobileAuth();
  const [tab, setTab] = useState<RecoveryTab>('active');
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const { pending } = useOfflineQueue();

  const activeQuery = useQuery<RecoveryListItem[], Error>(listQuery(false));
  const completedQuery = useQuery<RecoveryListItem[], Error>(listQuery(true));
  const current = tab === 'active' ? activeQuery : completedQuery;

  const acceptMutation = useMutation({
    mutationFn: (caseId: string) =>
      mobileApi.post(`/api/mobile/recoveries/${caseId}/accept`, {}),
    onMutate: (caseId) => setAcceptingId(caseId),
    onSuccess: () => {
      toast.success('Job accepted — it is yours');
      void queryClient.invalidateQueries({ queryKey: ['mobile-recoveries'] });
      void queryClient.invalidateQueries({ queryKey: ['mobile-assignments'] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Could not accept the job');
      void queryClient.invalidateQueries({ queryKey: ['mobile-recoveries'] });
    },
    onSettled: () => setAcceptingId(null),
  });

  const handleLogout = useCallback(() => {
    logout();
    router.replace('/m/login');
  }, [logout, router]);

  const openRecovery = useCallback(
    (r: RecoveryListItem) => {
      router.push(
        r.sourceJobId
          ? `/m/assignments/detailing/${r.sourceJobId}`
          : `/m/recoveries/${r.id}`,
      );
    },
    [router],
  );

  // Pool ordering: mine → unclaimed → taken; urgent first inside each band.
  const displayed = useMemo(() => {
    const list = current.data ?? [];
    if (tab === 'completed') return list;
    const band = (r: RecoveryListItem) => (r.mine ? 0 : !r.assigneeName ? 1 : 2);
    const urgent = (r: RecoveryListItem) => (r.urgency?.toUpperCase() === 'URGENT' ? 0 : 1);
    return [...list].sort(
      (a, b) =>
        band(a) - band(b) ||
        urgent(a) - urgent(b) ||
        b.reportedAt.localeCompare(a.reportedAt),
    );
  }, [current.data, tab]);

  if (current.isError && current.error instanceof MobileApiError && current.error.status === 401) {
    handleLogout();
    return null;
  }

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="Recoveries"
        actions={
          <MobileHeaderAction
            onClick={() => void current.refetch()}
            disabled={current.isFetching}
            label="Refresh recoveries"
          >
            <RefreshIcon spinning={current.isFetching && !current.isLoading} />
          </MobileHeaderAction>
        }
      />

      {current.isFetching && !current.isLoading && (
        <div aria-hidden className="h-0.5 w-full overflow-hidden bg-[var(--color-warm-border)]">
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)]" />
        </div>
      )}

      {/* Stats strip — same recipe as the Jobs screen */}
      <div className="flex gap-2 px-4 pt-3">
        <Stat label="Active" value={fmtCount(activeQuery.data?.length)} tone="text-[var(--color-primary-dark)]" />
        <Stat label="Completed" value={fmtCount(completedQuery.data?.length)} tone="text-emerald-600" />
        <Stat label="Queued" value={String(pending)} tone={pending > 0 ? 'text-amber-600' : 'text-neutral-500'} />
      </div>

      {/* Segmented control */}
      <div className="px-4 pt-3">
        <div role="tablist" aria-label="Recovery tabs" className="flex rounded-xl border border-[var(--color-warm-border)] bg-white p-1">
          {TABS.map(({ value, label }) => (
            <button
              key={value}
              role="tab"
              type="button"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={`interactive min-h-[44px] flex-1 rounded-lg text-sm font-semibold transition-colors ${
                tab === value
                  ? 'bg-[var(--color-primary-50,#fdf3e0)] text-[var(--color-primary-dark)] shadow-sm'
                  : 'text-neutral-500'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Report Recovery / Breakdown CTA */}
      <div className="px-4 pt-3 pb-1">
        <Button
          size="lg"
          className="w-full font-semibold"
          onClick={() => router.push('/m/recoveries/new')}
          icon={
            <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
          }
        >
          Report Recovery / Breakdown
        </Button>
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        {current.isLoading ? (
          <div className="flex flex-1 items-center justify-center py-20">
            <Spinner size="lg" />
          </div>
        ) : current.isError ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
            <EmptyState
              tone="error"
              title="Could not load recoveries"
              description={current.error.message}
              action={
                <Button variant="command" size="sm" onClick={() => void current.refetch()}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : displayed.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
            <EmptyState
              title={tab === 'completed' ? 'No completed recoveries' : 'No open recoveries'}
              description={
                tab === 'completed'
                  ? 'Resolved recoveries from the last 60 days appear here.'
                  : 'No open recoveries right now. Tap refresh to check again.'
              }
              action={
                <Button variant="command" size="sm" onClick={() => void current.refetch()}>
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
                  onClick={() => openRecovery(r)}
                  onAccept={
                    tab === 'active' && !r.mine && !r.assigneeName
                      ? () => acceptMutation.mutate(r.id)
                      : undefined
                  }
                  accepting={acceptingId === r.id}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="card flex flex-1 flex-col items-center justify-center p-3">
      <span className={`text-lg font-bold tabular-nums ${tone}`}>{value}</span>
      <span className="crm-caption">{label}</span>
    </div>
  );
}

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
