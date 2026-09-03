'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import type { CustomerClaimDto } from './claimTypes';
import { postJson, type PromoteResponse } from './claimApi';
import {
  ApprovedSection,
  RejectSection,
  ReviewSection,
  TerminalSection,
} from './ClaimActionSections';
import { isTerminalStatus } from './claimAction.helpers';

/* ------------------------------------------------------------------ *
 * Status-specific action panel — approve/reject/promote flows plus the
 * terminal-state summaries. Owns the review form state and mutations.
 * ------------------------------------------------------------------ */

export default function ClaimActionPanel({
  claim,
  onClose,
  onMutated,
}: {
  claim: CustomerClaimDto;
  onClose: () => void;
  onMutated: () => void;
}) {
  const queryClient = useQueryClient();
  const { canDo, canEdit } = useModulePermissions('customer-charges');

  // Approve form state
  const [customerCode, setCustomerCode] = useState(claim.customerCode ?? '');
  const [customerName, setCustomerName] = useState(claim.customerName ?? '');
  const [amountOverride, setAmountOverride] = useState('');

  // Reject flow state
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess calls onMutated(), which invalidates ['customer-claims'] and refetches the open claim
  const approve = useMutation({
    mutationFn: () => {
      const trimmedOverride = amountOverride.trim();
      const parsedOverride = trimmedOverride === '' ? undefined : Number(trimmedOverride);
      return postJson(`/api/customer-claims/${claim.id}/approve`, {
        customerCode: customerCode.trim(),
        customerName: customerName.trim(),
        ...(parsedOverride != null && !Number.isNaN(parsedOverride)
          ? { amount: parsedOverride }
          : {}),
      });
    },
    onSuccess: () => {
      toast.success(`${claim.claimRef} approved`);
      onMutated();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Approve failed');
    },
  });

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess calls onMutated(), which invalidates ['customer-claims'] and refetches the open claim
  const reject = useMutation({
    mutationFn: () =>
      postJson(`/api/customer-claims/${claim.id}/reject`, { reason: rejectReason.trim() }),
    onSuccess: () => {
      toast.success(`${claim.claimRef} rejected`);
      setRejecting(false);
      setRejectReason('');
      onMutated();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Reject failed');
    },
  });

  const promote = useMutation<PromoteResponse>({
    mutationFn: () => postJson<PromoteResponse>(`/api/customer-claims/${claim.id}/promote`, {}),
    onSuccess: (res) => {
      toast.success(`${claim.claimRef} promoted to charge`);
      void queryClient.invalidateQueries({ queryKey: ['customer-charges'] });
      onMutated();
      void res;
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Promote failed');
    },
  });

  const busy = approve.isPending || reject.isPending || promote.isPending;
  const promotedChargeId = promote.data?.data?.chargeId ?? claim.chargeId;

  const cancelReject = () => {
    setRejecting(false);
    setRejectReason('');
  };

  return (
    <>
      {claim.status === 'SUBMITTED' && (
        rejecting ? (
          <RejectSection
            claim={claim}
            rejectReason={rejectReason}
            pending={reject.isPending}
            canDo={canDo}
            onReason={setRejectReason}
            onCancel={cancelReject}
            onConfirm={() => reject.mutate()}
          />
        ) : (
          <ReviewSection
            claim={claim}
            customerCode={customerCode}
            customerName={customerName}
            amountOverride={amountOverride}
            busy={busy}
            approving={approve.isPending}
            canDo={canDo}
            canEdit={canEdit}
            onCustomerCode={setCustomerCode}
            onCustomerName={setCustomerName}
            onAmountOverride={setAmountOverride}
            onReject={() => setRejecting(true)}
            onApprove={() => approve.mutate()}
          />
        )
      )}

      {claim.status === 'APPROVED' && (
        <ApprovedSection
          claim={claim}
          promotedChargeId={promotedChargeId}
          busy={busy}
          promoting={promote.isPending}
          canDo={canDo}
          onPromote={() => promote.mutate()}
        />
      )}

      {isTerminalStatus(claim.status) && <TerminalSection claim={claim} />}

      <div className="flex justify-end border-t border-neutral-100 pt-4">
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          Close
        </Button>
      </div>
    </>
  );
}
