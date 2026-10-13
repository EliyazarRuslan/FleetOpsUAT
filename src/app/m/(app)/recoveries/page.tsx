'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { recoveryDetailRoute, recoveryJobFormRoute } from '@/lib/mobile/routes';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import RecoveryRow, { type RecoveryListItem } from '@/components/mobile/RecoveryRow';
import { isUnclaimed } from '@/components/mobile/recovery-row/recoveryRow.helpers';
import AssignSrtSheet from '@/components/mobile/AssignSrtSheet';
import LeadActionsSheet from '@/components/mobile/LeadActionsSheet';
import MemberActionsSheet from '@/components/mobile/MemberActionsSheet';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import RefreshIcon from '@/components/mobile/RefreshIcon';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import type { SrtLeadDto } from '@/lib/mobile/types';
import RosterSlotChips from '@/components/mobile/RosterSlotChips';
import { prefetchRecoveryPoolJobDetails } from '@/lib/mobile/prefetchJobs';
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

const leadSheetSubtitle = (isLead: boolean): string =>
  isLead ? 'No. 1 SRT — decide what happens with this job' : 'Decide what happens with this job';

/** Toast after a decision-sheet action; anything unlisted = pending replacement. */
const LEAD_ACTION_TOAST: Partial<Record<string, string>> = {
  CANCEL: 'Job cancelled',
  PEND: 'Job pended',
  RETURN_POOL: 'Job returned to the pool',
};

/** Pool ordering: mine → unclaimed → taken; urgent first inside each band; newest first. */
function sortPool(list: readonly RecoveryListItem[]): RecoveryListItem[] {
  const band = (r: RecoveryListItem) => (r.mine ? 0 : !r.assigneeName ? 1 : 2);
  const urgent = (r: RecoveryListItem) => (r.urgency?.toUpperCase() === 'URGENT' ? 0 : 1);
  return [...list].sort(
    (a, b) => band(a) - band(b) || urgent(a) - urgent(b) || b.reportedAt.localeCompare(a.reportedAt),
  );
}

/**
 * What a tap on a pool row does: rostered SRTs (No. 1–3) get the decision
 * sheet for active breakdowns; the holder gets their member sheet; anyone
 * else reviews read-only. Accidents and completed cases open directly.
 */
function recoveryTapAction(r: RecoveryListItem, tab: RecoveryTab, canDecide: boolean): 'decide' | 'member' | 'review' | 'open' {
  const isBreakdown = (r.incidentType ?? 'BREAKDOWN').toUpperCase() !== 'ACCIDENT';
  if (tab !== 'active' || !isBreakdown) return 'open';
  if (canDecide) return 'decide';
  return r.mine ? 'member' : 'review';
}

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
  const { pending, online } = useOfflineQueue();

  const activeQuery = useQuery<RecoveryListItem[], Error>(listQuery(false));
  const completedQuery = useQuery<RecoveryListItem[], Error>({
    ...listQuery(true),
    enabled: tab === 'completed',
  });
  const current = tab === 'active' ? activeQuery : completedQuery;

  // Warm the persisted cache with the detailing job behind each replicated
  // pool item (`sourceJobId`) so the Recoveries Form opens offline. Online
  // only; throttled to once per distinct pool snapshot — same
  // id-signature-ref pattern as the Jobs list's prefetch.
  const activeItems = activeQuery.data;
  const prefetchedFor = useRef<string>('');
  useEffect(() => {
    if (!online || !activeItems) return;
    const sig = activeItems.map((r) => r.sourceJobId ?? '').join(',');
    if (sig === prefetchedFor.current) return;
    prefetchedFor.current = sig;
    void prefetchRecoveryPoolJobDetails(queryClient, activeItems);
  }, [online, activeItems, queryClient]);

  // "Nombor 1 SRT" — today's roster Main (manual nomination as fallback)
  // may distribute pool jobs.
  const srtLeadQuery = useQuery<SrtLeadDto, Error>({
    queryKey: ['mobile-srt-lead'],
    queryFn: ({ signal }) => mobileApi.get<SrtLeadDto>('/api/mobile/srt-lead', signal),
    staleTime: 5 * 60 * 1000,
  });
  const isLead = srtLeadQuery.data?.isMe === true;
  const mySlot = srtLeadQuery.data?.mySlot ?? null;
  // No. 1, No. 2, and No. 3 share the decision sheet. Accept must not claim first.
  const canDecide = srtLeadQuery.data?.canDispatch === true;
  const weekLead = srtLeadQuery.data?.lead ?? null;
  const [assignTarget, setAssignTarget] = useState<RecoveryListItem | null>(null);
  const [leadTarget, setLeadTarget] = useState<RecoveryListItem | null>(null);
  const [memberTarget, setMemberTarget] = useState<RecoveryListItem | null>(null);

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

  const navigateToRecovery = useCallback(
    (r: RecoveryListItem, opts?: { review?: boolean }) => {
      router.push(
        r.sourceJobId
          ? recoveryJobFormRoute(r.sourceJobId, { review: opts?.review })
          : recoveryDetailRoute(r.id),
      );
    },
    [router],
  );

  // No. 1, No. 2, and No. 3: every active breakdown opens the decision sheet
  // (Review / Assign / Proceeding / Pend / Cancel). Accept does not claim
  // the job — Proceeding does. An SRT who is not rostered today still claims
  // from the row, or opens someone else's job in review.
  const openRecovery = useCallback(
    (r: RecoveryListItem) => {
      const action = recoveryTapAction(r, tab, canDecide);
      if (action === 'decide') setLeadTarget(r);
      else if (action === 'member') setMemberTarget(r);
      else navigateToRecovery(r, action === 'review' ? { review: true } : undefined);
    },
    [tab, canDecide, navigateToRecovery],
  );

  /** Off-roster Accept still claims immediately. Rostered SRTs get the sheet. */
  const acceptCase = acceptMutation.mutate;
  const handleAccept = useCallback(
    (caseId: string) => {
      const target = (activeQuery.data ?? []).find((r) => r.id === caseId);
      if (target && canDecide) {
        setLeadTarget(target);
        return;
      }
      acceptCase(caseId, {
        onSuccess: () => {
          if (target) navigateToRecovery(target);
        },
      });
    },
    [activeQuery.data, acceptCase, navigateToRecovery, canDecide],
  );

  /** Decision sheet → Proceeding: claim (unless already mine), then open the form. */
  const proceedWithLead = useCallback(() => {
    if (!leadTarget) return;
    const target = leadTarget;
    const open = () => {
      setLeadTarget(null);
      navigateToRecovery(target);
    };
    if (target.mine) open();
    else acceptCase(target.id, { onSuccess: open });
  }, [leadTarget, acceptCase, navigateToRecovery]);

  // Pool ordering: mine → unclaimed → taken; urgent first inside each band.
  const displayed = useMemo(
    () => (tab === 'completed' ? current.data ?? [] : sortPool(current.data ?? [])),
    [current.data, tab],
  );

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

      <RosterSlotChips slots={srtLeadQuery.data?.slots} mySlot={srtLeadQuery.data?.mySlot ?? null} />

      {current.isFetching && !current.isLoading && (
        <div aria-hidden className="h-0.5 w-full overflow-hidden bg-[var(--color-warm-border)]">
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)]" />
        </div>
      )}

      <RecoveriesToolbar
        isLead={isLead}
        mySlot={mySlot}
        canDecide={canDecide}
        activeCount={activeQuery.data?.length}
        completedCount={completedQuery.data?.length}
        pending={pending}
        tab={tab}
        onTab={setTab}
        onReport={() => router.push('/m/recoveries/new')}
      />

      <RecoveryListSection
        current={current}
        displayed={displayed}
        tab={tab}
        acceptingId={acceptingId}
        onOpen={openRecovery}
        onAccept={handleAccept}
      />

      {/* No. 1 / 2 / 3 decision sheet — review / assign / proceed / pend / cancel */}
      <LeadActionsSheet
        recovery={leadTarget}
        subtitle={leadSheetSubtitle(isLead)}
        onClose={() => setLeadTarget(null)}
        onAssign={() => setAssignTarget(leadTarget)}
        onReview={() => {
          if (leadTarget) navigateToRecovery(leadTarget, { review: true });
        }}
        proceeding={leadTarget != null && acceptingId === leadTarget.id}
        onProceed={proceedWithLead}
        onActionDone={(action) => {
          toast.success(LEAD_ACTION_TOAST[action] ?? 'Job marked pending replacement');
          void queryClient.invalidateQueries({ queryKey: ['mobile-recoveries'] });
          void queryClient.invalidateQueries({ queryKey: ['mobile-assignments'] });
        }}
      />

      {/* No. 2/3 SRT sheet — open the job, or hand it back with a reason */}
      <MemberActionsSheet
        recovery={memberTarget}
        lead={weekLead}
        onClose={() => setMemberTarget(null)}
        onOpenJob={() => {
          if (memberTarget) navigateToRecovery(memberTarget);
        }}
        onReturned={() => {
          toast.success('Job returned to the pool');
          void queryClient.invalidateQueries({ queryKey: ['mobile-recoveries'] });
          void queryClient.invalidateQueries({ queryKey: ['mobile-assignments'] });
        }}
      />

      {/* Week-lead assign picker */}
      <AssignSrtSheet
        isOpen={assignTarget != null}
        onClose={() => setAssignTarget(null)}
        recoveryId={assignTarget?.id ?? ''}
        vehicleLabel={assignTarget?.vehiclePlate ?? assignTarget?.vehicleNumber ?? ''}
        currentAssigneeName={assignTarget?.assigneeName}
        onSuccess={(assignedToName) => {
          toast.success(`Assigned to ${assignedToName}`);
          setAssignTarget(null);
          void queryClient.invalidateQueries({ queryKey: ['mobile-recoveries'] });
          void queryClient.invalidateQueries({ queryKey: ['mobile-assignments'] });
        }}
      />
    </div>
  );
}

function RecoveriesToolbar({
  isLead,
  mySlot,
  canDecide,
  activeCount,
  completedCount,
  pending,
  tab,
  onTab,
  onReport,
}: {
  isLead: boolean;
  mySlot: 1 | 2 | 3 | null;
  canDecide: boolean;
  activeCount: number | undefined;
  completedCount: number | undefined;
  pending: number;
  tab: RecoveryTab;
  onTab: (tab: RecoveryTab) => void;
  onReport: () => void;
}) {
  const slotLabel = isLead ? 1 : mySlot;
  return (
    <>
      {canDecide && slotLabel != null && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-[var(--color-primary)]/40 bg-[var(--color-primary)]/10 px-3 py-2">
          {isLead && <span aria-hidden className="text-sm">👑</span>}
          <p className="text-xs font-semibold text-[var(--color-primary-dark,#b47500)]">
            You are No. {slotLabel} SRT today — tap a breakdown job to review, assign, or proceed.
          </p>
        </div>
      )}

      {/* Stats strip — same recipe as the Jobs screen */}
      <div className="flex gap-2 px-4 pt-3">
        <Stat label="Active" value={fmtCount(activeCount)} tone="text-[var(--color-primary-dark)]" />
        <Stat label="Completed" value={fmtCount(completedCount)} tone="text-emerald-600" />
        <Stat label="Queued" value={String(pending)} tone={pending > 0 ? 'text-amber-600' : 'text-neutral-500'} />
      </div>

      {/* Segmented control */}
      <div className="px-4 pt-3">
        <div role="tablist" aria-label="Recovery tabs" className="flex rounded-lg border border-[var(--color-warm-border)] bg-white p-1">
          {TABS.map(({ value, label }) => (
            <button
              key={value}
              role="tab"
              type="button"
              aria-selected={tab === value}
              onClick={() => onTab(value)}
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
          onClick={onReport}
          icon={
            <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
          }
        >
          Report Recovery / Breakdown
        </Button>
      </div>
    </>
  );
}

function RecoveryListSection({
  current,
  displayed,
  tab,
  acceptingId,
  onOpen,
  onAccept,
}: {
  current: UseQueryResult<RecoveryListItem[], Error>;
  displayed: RecoveryListItem[];
  tab: RecoveryTab;
  acceptingId: string | null;
  onOpen: (r: RecoveryListItem) => void;
  onAccept: (id: string) => void;
}) {
  return (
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
                ? 'Recoveries you finished (at workshop or resolved) from the last 60 days appear here.'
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
                onClick={() => onOpen(r)}
                onAccept={
                  // Any SRT (1/2/3) may claim an unclaimed pool job — first Accept wins.
                  tab === 'active' && isUnclaimed(r) && !r.mine
                    ? () => onAccept(r.id)
                    : undefined
                }
                accepting={acceptingId === r.id}
              />
            </li>
          ))}
        </ul>
      )}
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

