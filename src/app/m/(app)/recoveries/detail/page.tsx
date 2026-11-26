'use client';

import { useState, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { recoveryJobFormRoute } from '@/lib/mobile/routes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import MobileHeaderAction from '@/components/mobile/MobileHeaderAction';
import RefreshIcon from '@/components/mobile/RefreshIcon';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import DispatchTowSheet from '@/components/mobile/DispatchTowSheet';
import IssueVoucherSheet from '@/components/mobile/IssueVoucherSheet';
import AssignSrtSheet from '@/components/mobile/AssignSrtSheet';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { toast } from '@/components/ui/Toast';
import StartAccidentButton from '@/components/mobile/StartAccidentButton';
import RecoveryActions from './_components/RecoveryActions';
import RecoveryFacts from './_components/RecoveryFacts';
import RecoveryHeader from './_components/RecoveryHeader';
import RecoveryLifecycle from './_components/RecoveryLifecycle';
import type { RecoveryDetail } from './_components/types';

/** Header title + the labels the bottom sheets show while data is still loading. */
function sheetLabels(data: RecoveryDetail | undefined) {
  return {
    title: data?.vehiclePlate ?? data?.vehicleNumber ?? 'Recovery',
    vehicleLabel: data?.vehiclePlate ?? data?.vehicleNumber ?? '',
    customerLabel: data?.customerName ?? '',
    assigneeName: data?.assignedToName,
  };
}

function loadErrorDescription(error: unknown): string {
  return error instanceof Error ? error.message : 'Recovery not found';
}

/**
 * Recovery Detail screen — mobile-web console.
 *
 * Same facts as the native Android RecoveryDetailScreen, organised around the
 * next decision: plate-led identity with field progress and call buttons,
 * the caller's next step (Accept / On Site / Recovered), the case actions
 * with what each does, then the supporting facts grouped.
 */
export default function RecoveryDetailPage() {
  const router = useRouter();
  // Record id lives in the query string (?id=) — static, precached route.
  const id = useSearchParams().get('id') ?? '';
  const queryClient = useQueryClient();

  const [showDispatchSheet, setShowDispatchSheet] = useState(false);
  const [showVoucherSheet, setShowVoucherSheet] = useState(false);
  const [showAssignSheet, setShowAssignSheet] = useState(false);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<
    RecoveryDetail,
    Error
  >({
    queryKey: ['mobile-recovery', id],
    queryFn: ({ signal }) =>
      mobileApi.get<RecoveryDetail>(`/api/mobile/recoveries/${id}`, signal),
    enabled: Boolean(id),
    staleTime: 30_000,
    retry: (count, err) => {
      if (err instanceof MobileApiError && err.status === 401) return false;
      return count < 2;
    },
  });

  const handleBack = useCallback(() => router.back(), [router]);

  const handleSheetSuccess = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['mobile-recovery', id] });
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); callback re-created when queryClient/id change
  }, [queryClient, id]);

  const acceptMutation = useMutation({
    mutationFn: () => mobileApi.post(`/api/mobile/recoveries/${id}/accept`, {}),
    onSuccess: () => {
      toast.success('Job accepted — it is yours');
      void queryClient.invalidateQueries({ queryKey: ['mobile-recovery', id] });
      void queryClient.invalidateQueries({ queryKey: ['mobile-recoveries'] });
      void queryClient.invalidateQueries({ queryKey: ['mobile-assignments'] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Could not accept the job');
      void queryClient.invalidateQueries({ queryKey: ['mobile-recovery', id] });
      void queryClient.invalidateQueries({ queryKey: ['mobile-recoveries'] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (recoveryStatus: 'ONSITE' | 'RECOVERED') =>
      mobileApi.post(`/api/mobile/recoveries/${id}/status`, { recoveryStatus }),
    onSuccess: (_res, recoveryStatus) => {
      toast.success(
        recoveryStatus === 'RECOVERED'
          ? 'Marked recovered — incentive claimed'
          : 'Marked on site',
      );
      void queryClient.invalidateQueries({ queryKey: ['mobile-recovery', id] });
      void queryClient.invalidateQueries({ queryKey: ['mobile-recoveries'] });
      void queryClient.invalidateQueries({ queryKey: ['mobile-assignments'] });
    },
    onError: (err: unknown) =>
      toast.error(err instanceof Error ? err.message : 'Could not update status'),
  });

  const labels = sheetLabels(data);

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title={labels.title}
        leading={<MobileBackButton onClick={handleBack} />}
        actions={
          <MobileHeaderAction
            onClick={() => void refetch()}
            disabled={isFetching}
            label="Refresh"
          >
            <RefreshIcon spinning={isFetching} />
          </MobileHeaderAction>
        }
      />

      {/* body */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        {isLoading ? (
          <div className="flex flex-1 items-center justify-center py-20">
            <Spinner size="lg" />
          </div>
        ) : isError || !data ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <EmptyState
              tone="error"
              title="Could not load recovery"
              description={loadErrorDescription(error)}
              action={
                <Button variant="command" size="sm" onClick={() => void refetch()}>
                  Try again
                </Button>
              }
            />
          </div>
        ) : (
          <DetailStack
            detail={data}
            accepting={acceptMutation.isPending}
            updating={statusMutation.isPending}
            onAccept={() => acceptMutation.mutate()}
            onStatus={(s) => statusMutation.mutate(s)}
            onDispatchTow={() => setShowDispatchSheet(true)}
            onIssueVoucher={() => setShowVoucherSheet(true)}
            onAssignSrt={() => setShowAssignSheet(true)}
            onOpenForm={(sourceJobId) => router.push(recoveryJobFormRoute(sourceJobId))}
          />
        )}
      </div>

      {/* Bottom sheets */}
      <DispatchTowSheet
        isOpen={showDispatchSheet}
        onClose={() => setShowDispatchSheet(false)}
        recoveryId={id}
        vehicleLabel={labels.vehicleLabel}
        customerLabel={labels.customerLabel}
        onSuccess={handleSheetSuccess}
      />
      <IssueVoucherSheet
        isOpen={showVoucherSheet}
        onClose={() => setShowVoucherSheet(false)}
        recoveryId={id}
        vehicleLabel={labels.vehicleLabel}
        customerLabel={labels.customerLabel}
        onSuccess={handleSheetSuccess}
      />
      <AssignSrtSheet
        isOpen={showAssignSheet}
        onClose={() => setShowAssignSheet(false)}
        recoveryId={id}
        vehicleLabel={labels.vehicleLabel}
        currentAssigneeName={labels.assigneeName}
        onSuccess={handleSheetSuccess}
      />
    </div>
  );
}

/** The loaded recovery: identity + contact, the next field step, the case
 *  facts grouped, then the actions with what each does. */
function DetailStack({
  detail,
  accepting,
  updating,
  onAccept,
  onStatus,
  onDispatchTow,
  onIssueVoucher,
  onAssignSrt,
  onOpenForm,
}: {
  detail: RecoveryDetail;
  accepting: boolean;
  updating: boolean;
  onAccept: () => void;
  onStatus: (s: 'ONSITE' | 'RECOVERED') => void;
  onDispatchTow: () => void;
  onIssueVoucher: () => void;
  onAssignSrt: () => void;
  onOpenForm: (sourceJobId: string) => void;
}) {
  const sourceJobId = detail.sourceJobId;
  return (
    <div className="mx-auto flex w-full max-w-lg md:max-w-none flex-col gap-3 px-4 pt-3 pb-8">
      <RecoveryHeader detail={detail} />
      <RecoveryLifecycle
        detail={detail}
        accepting={accepting}
        updating={updating}
        onAccept={onAccept}
        onStatus={onStatus}
      />
      <RecoveryActions
        onDispatchTow={onDispatchTow}
        onIssueVoucher={onIssueVoucher}
        onAssignSrt={onAssignSrt}
        onOpenForm={sourceJobId ? () => onOpenForm(sourceJobId) : undefined}
        accident={(detail.incidentType ?? '').toUpperCase() === 'ACCIDENT' ? <StartAccidentButton origin={{ recoveryId: detail.id }} /> : undefined}
      />
      <RecoveryFacts detail={detail} />
    </div>
  );
}
