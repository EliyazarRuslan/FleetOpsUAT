'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { recoveryDetailRoute, recoveryJobFormRoute } from '@/lib/mobile/routes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import type { RecoveryListItem } from '@/components/mobile/RecoveryRow';
import AssignSrtSheet from '@/components/mobile/AssignSrtSheet';
import LeadActionsSheet from '@/components/mobile/LeadActionsSheet';
import MemberActionsSheet from '@/components/mobile/MemberActionsSheet';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import RefreshIcon from '@/components/mobile/RefreshIcon';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import type { SrtLeadDto } from '@/lib/mobile/types';
import RosterSlotChips from '@/components/mobile/RosterSlotChips';
import { prefetchRecoveryPoolJobDetails } from '@/lib/mobile/prefetchJobs';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import {
  LEAD_ACTION_TOAST,
  leadSheetSubtitle,
  recoveryTapAction,
  sortPool,
} from './_lib/recoveryList';
import { recoveryListQuery } from './_lib/recoveryListQuery';
import RecoveriesToolbar from './_components/RecoveriesToolbar';
import RecoveryListSection from './_components/RecoveryListSection';
import NotificationBell from '@/components/mobile/notifications/NotificationBell';

/**
 * Recoveries — compact roster + role line, one summary line, and the pool
 * grouped as Yours / Open pool / Taken.
 *
 * Active work only: every open recovery (shared pool: mine first, then
 * unclaimed — first Accept wins — then jobs other SRTs hold). Completed
 * recoveries live on /m/completed (More sheet). Tap-through: replicated
 * recovery-lane cases open the Recovery Form on the source job; legacy cases
 * open the case detail hub.
 */
export default function RecoveriesPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { logout } = useMobileAuth();
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const { online } = useOfflineQueue();

  const activeQuery = useQuery<RecoveryListItem[], Error>(recoveryListQuery(false));
  const current = activeQuery;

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
      const action = recoveryTapAction(r, 'active', canDecide);
      if (action === 'decide') setLeadTarget(r);
      else if (action === 'member') setMemberTarget(r);
      else navigateToRecovery(r, action === 'review' ? { review: true } : undefined);
    },
    [canDecide, navigateToRecovery],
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
  const displayed = useMemo(() => sortPool(current.data ?? []), [current.data]);

  if (current.isError && current.error instanceof MobileApiError && current.error.status === 401) {
    handleLogout();
    return null;
  }

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="Recoveries"
        actions={
          <>
            <Button
              size="md"
              className="text-mobile-support font-semibold"
              aria-label="Report a recovery or breakdown"
              onClick={() => router.push('/m/recoveries/new')}
              icon={
                <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
              }
            >
              Report
            </Button>
            <NotificationBell />
            <MobileHeaderAction
              onClick={() => void current.refetch()}
              disabled={current.isFetching}
              label="Refresh recoveries"
            >
              <RefreshIcon spinning={current.isFetching && !current.isLoading} />
            </MobileHeaderAction>
          </>
        }
      />

      <RosterSlotChips slots={srtLeadQuery.data?.slots} mySlot={srtLeadQuery.data?.mySlot ?? null} />

      {current.isFetching && !current.isLoading && (
        <div aria-hidden className="h-0.5 w-full overflow-hidden bg-[var(--color-warm-border)]">
          <div className="h-full animate-[progress_1.2s_ease-in-out_infinite] bg-[var(--color-primary)] motion-reduce:animate-none" />
        </div>
      )}

      <RecoveriesToolbar
        isLead={isLead}
        mySlot={mySlot}
        canDecide={canDecide}
        activeCount={activeQuery.data?.length}
      />

      <RecoveryListSection
        current={current}
        displayed={displayed}
        tab="active"
        online={online}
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
