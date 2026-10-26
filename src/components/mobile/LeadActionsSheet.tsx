'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import type { RecoveryDto } from '@/lib/mobile/types';
import type { LeadAction } from './lead-actions/types';
import LeadJobDetails from './lead-actions/LeadJobDetails';
import LeadActionMenu from './lead-actions/LeadActionMenu';

interface LeadActionsSheetProps {
  recovery: RecoveryDto | null;
  onClose: () => void;
  /** Open the SRT picker for this case. */
  onAssign: () => void;
  /** Open the full job (Recovery Form / case page) to read it — the lead's
   *  open never auto-starts, so this is a safe review before deciding. */
  onReview: () => void;
  /** Take the job yourself (Accept) and proceed to it. */
  onProceed: () => void;
  proceeding?: boolean;
  /** Subtitle under the plate. No. 1 and rostered standbys share this sheet. */
  subtitle?: string;
  /** Fired after a PEND / PEND_REPLACEMENT / CANCEL lands — parent refreshes. */
  onActionDone: (action: LeadAction) => void;
}

const REASON_LABEL: Record<LeadAction, string> = {
  CANCEL: 'Cancel reason',
  PEND: 'Pend reason',
  PEND_REPLACEMENT: 'Note (optional)',
  RETURN_POOL: 'Why return this job to the pool?',
};

const REASON_PLACEHOLDER: Record<LeadAction, string> = {
  CANCEL: 'Why?',
  PEND: 'Why?',
  PEND_REPLACEMENT: 'e.g. no replacement van available until Thursday',
  RETURN_POOL: 'e.g. currently on another recovery',
};

/**
 * Decision sheet for a rostered SRT. Opens when they tap a breakdown card or
 * Accept Job — the claim does not start until they choose Proceeding. Shows
 * the job's details and Review / Assign / Proceeding / Pend / Cancel / Pend
 * replacement. Pend + Cancel expand an inline reason step before confirming.
 */
export default function LeadActionsSheet({
  recovery,
  onClose,
  onAssign,
  onReview,
  onProceed,
  proceeding,
  onActionDone,
  subtitle = 'Decide what happens with this job',
}: LeadActionsSheetProps) {
  // null = action menu; otherwise the reason step for that action.
  const [reasonFor, setReasonFor] = useState<LeadAction | null>(null);
  const [reason, setReason] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);

  const { mutate: apply, isPending } = useMutation({
    mutationFn: (payload: { action: LeadAction; reason?: string }) =>
      payload.action === 'RETURN_POOL'
        ? mobileApi.post(`/api/mobile/recoveries/${recovery?.id}/release`, {
            reason: payload.reason ?? '',
          })
        : mobileApi.post(`/api/mobile/recoveries/${recovery?.id}/lead-action`, payload),
    onSuccess: (_res, payload) => {
      onActionDone(payload.action);
      handleClose();
    },
    onError: (err: unknown) => {
      setServerError(err instanceof MobileApiError ? err.message : 'Action failed');
    },
  });

  function resetReasonStep() {
    setReasonFor(null);
    setReason('');
    setServerError(null);
  }

  function handleClose() {
    resetReasonStep();
    onClose();
  }

  function confirmReason() {
    if (reasonFor == null) return;
    setServerError(null);
    apply({
      action: reasonFor,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    });
  }

  if (!recovery) return null;
  const title = recovery.vehiclePlate || recovery.vehicleNumber;
  // Pend replacement takes an optional note; Pend / Cancel need a reason.
  const reasonMissing = reasonFor !== 'PEND_REPLACEMENT' && reason.trim().length === 0;

  return (
    <Dialog
      isOpen
      onClose={handleClose}
      variant="sheet-bottom"
      ariaLabel="No. 1 SRT actions"
      blockBackdropClose={isPending}
      header={
        <div>
          <p className="text-base font-semibold text-neutral-900">{title}</p>
          <p className="mt-0.5 text-xs text-neutral-500">{subtitle}</p>
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-6 py-4 pb-6">
        {serverError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {serverError}
          </div>
        )}

        {/* ── Job details ── */}
        <LeadJobDetails recovery={recovery} title={title} />

        {reasonFor == null ? (
          /* ── Action menu ── */
          <LeadActionMenu
            proceeding={proceeding}
            onReview={() => {
              handleClose();
              onReview();
            }}
            onAssign={() => {
              handleClose();
              onAssign();
            }}
            onProceed={onProceed}
            onChooseReason={setReasonFor}
          />
        ) : (
          /* ── Reason step ── */
          <div className="flex flex-col gap-3">
            <label className="text-xs font-semibold uppercase tracking-[0.08em] text-neutral-500">
              {REASON_LABEL[reasonFor]}
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={500}
                autoFocus
                placeholder={REASON_PLACEHOLDER[reasonFor]}
                className="mt-1.5 w-full rounded-md border border-[var(--color-warm-border)] bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-neutral-800 focus:border-[var(--color-primary)] focus:outline-none"
              />
            </label>
            <div className="flex gap-3">
              <Button
                variant="command"
                size="md"
                className="flex-1"
                type="button"
                disabled={isPending}
                onClick={resetReasonStep}
              >
                Back
              </Button>
              <Button
                variant={reasonFor === 'CANCEL' || reasonFor === 'RETURN_POOL' ? 'danger' : 'primary'}
                size="md"
                className="flex-1"
                type="button"
                loading={isPending}
                disabled={isPending || reasonMissing}
                onClick={confirmReason}
              >
                {reasonFor === 'CANCEL' ? 'Cancel Job' : reasonFor === 'RETURN_POOL' ? 'Return to pool' : 'Confirm'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
