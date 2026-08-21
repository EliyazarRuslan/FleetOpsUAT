'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { formatRelative } from '@/lib/mobile/format';
import type { RecoveryDto } from '@/lib/mobile/types';
import { cn } from '@/lib/utils';

type LeadAction = 'PEND' | 'PEND_REPLACEMENT' | 'CANCEL';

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
  /** Fired after a PEND / PEND_REPLACEMENT / CANCEL lands — parent refreshes. */
  onActionDone: (action: LeadAction) => void;
}

/**
 * "Nombor 1 SRT" decision sheet — opens when the week lead taps a breakdown
 * card (anywhere but Accept). Shows the job's details and the lead's five
 * calls: Assign / Proceeding / Pend with reason / Cancel with reason / Pend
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
}: LeadActionsSheetProps) {
  // null = action menu; otherwise the reason step for that action.
  const [reasonFor, setReasonFor] = useState<LeadAction | null>(null);
  const [reason, setReason] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);

  const { mutate: apply, isPending } = useMutation({
    mutationFn: (payload: { action: LeadAction; reason?: string }) =>
      mobileApi.post(`/api/mobile/recoveries/${recovery?.id}/lead-action`, payload),
    onSuccess: (_res, payload) => {
      onActionDone(payload.action);
      handleClose();
    },
    onError: (err: unknown) => {
      setServerError(err instanceof MobileApiError ? err.message : 'Action failed');
    },
  });

  function handleClose() {
    setReasonFor(null);
    setReason('');
    setServerError(null);
    onClose();
  }

  if (!recovery) return null;
  const title = recovery.vehiclePlate || recovery.vehicleNumber;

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
          <p className="mt-0.5 text-xs text-neutral-500">
            No. 1 SRT — decide what happens with this job
          </p>
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-6 py-4 pb-6">
        {serverError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {serverError}
          </div>
        )}

        {/* ── Job details ── */}
        <div className="rounded-xl border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)]/60 px-3.5 py-3 text-xs">
          <DetailLine label="Vehicle" value={`${title}${recovery.vehicleModel ? ` · ${recovery.vehicleModel}` : ''}`} />
          {recovery.summary && <DetailLine label="Job" value={recovery.summary} />}
          {recovery.location && <DetailLine label="Location" value={recovery.location} />}
          {recovery.customerName && (
            <p className="flex gap-2 py-0.5">
              <span className="w-20 shrink-0 font-semibold uppercase tracking-[0.08em] text-neutral-400">
                Customer
              </span>
              <span className="min-w-0 text-neutral-700">
                {recovery.customerName}
                {recovery.customerPhone && (
                  <>
                    {' · '}
                    <a
                      href={`tel:${recovery.customerPhone.replace(/[^+\d]/g, '')}`}
                      className="font-semibold text-[var(--color-primary-dark)] underline underline-offset-2"
                    >
                      {recovery.customerPhone}
                    </a>
                  </>
                )}
              </span>
            </p>
          )}
          <DetailLine label="Reported" value={formatRelative(recovery.reportedAt)} />
          {recovery.replacementNeeded && (
            <DetailLine label="Replacement" value="Required — not assigned yet" />
          )}
          {recovery.replacementVehicle && (
            <DetailLine label="Replacement" value={`Issued — ${recovery.replacementVehicle}`} />
          )}
          {recovery.assigneeName && <DetailLine label="Held by" value={recovery.assigneeName} />}
          {recovery.holdStatus && (
            <DetailLine
              label="On hold"
              value={`${recovery.holdStatus === 'PEND_REPLACEMENT' ? 'Pending replacement' : 'Pended'}${recovery.holdReason ? ` — ${recovery.holdReason}` : ''}`}
            />
          )}
        </div>

        {reasonFor == null ? (
          /* ── Action menu ── */
          <div className="flex flex-col gap-2">
            <ActionRow
              label="Review job"
              hint="Open the full job details first — nothing starts"
              onClick={() => {
                handleClose();
                onReview();
              }}
            />
            <ActionRow
              label="Assign job"
              hint="Hand this job to another SRT"
              onClick={() => {
                handleClose();
                onAssign();
              }}
            />
            <ActionRow
              label={proceeding ? 'Taking the job…' : 'Proceeding'}
              hint="Take this job yourself and go"
              disabled={proceeding}
              onClick={onProceed}
            />
            <ActionRow
              label="Pend job"
              hint="Park the job with a reason"
              onClick={() => setReasonFor('PEND')}
            />
            <ActionRow
              label="Pend replacement"
              hint="Waiting on a replacement vehicle"
              onClick={() => setReasonFor('PEND_REPLACEMENT')}
            />
            <ActionRow
              label="Cancel job"
              hint="Cancel with a reason — removes it from the pool"
              tone="danger"
              onClick={() => setReasonFor('CANCEL')}
            />
          </div>
        ) : (
          /* ── Reason step ── */
          <div className="flex flex-col gap-3">
            <label className="text-xs font-semibold uppercase tracking-[0.08em] text-neutral-500">
              {reasonFor === 'CANCEL'
                ? 'Cancel reason'
                : reasonFor === 'PEND'
                  ? 'Pend reason'
                  : 'Note (optional)'}
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={500}
                autoFocus
                placeholder={
                  reasonFor === 'PEND_REPLACEMENT'
                    ? 'e.g. no replacement van available until Thursday'
                    : 'Why?'
                }
                className="mt-1.5 w-full rounded-xl border border-[var(--color-warm-border)] bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-neutral-800 focus:border-[var(--color-primary)] focus:outline-none"
              />
            </label>
            <div className="flex gap-3">
              <Button
                variant="command"
                size="md"
                className="flex-1"
                type="button"
                disabled={isPending}
                onClick={() => {
                  setReasonFor(null);
                  setReason('');
                  setServerError(null);
                }}
              >
                Back
              </Button>
              <Button
                variant={reasonFor === 'CANCEL' ? 'danger' : 'primary'}
                size="md"
                className="flex-1"
                type="button"
                loading={isPending}
                disabled={
                  isPending ||
                  (reasonFor !== 'PEND_REPLACEMENT' && reason.trim().length === 0)
                }
                onClick={() => {
                  setServerError(null);
                  apply({
                    action: reasonFor,
                    ...(reason.trim() ? { reason: reason.trim() } : {}),
                  });
                }}
              >
                {reasonFor === 'CANCEL' ? 'Cancel Job' : 'Confirm'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function DetailLine({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex gap-2 py-0.5">
      <span className="w-20 shrink-0 font-semibold uppercase tracking-[0.08em] text-neutral-400">
        {label}
      </span>
      <span className="min-w-0 text-neutral-700">{value}</span>
    </p>
  );
}

function ActionRow({
  label,
  hint,
  onClick,
  tone,
  disabled,
}: {
  label: string;
  hint: string;
  onClick: () => void;
  tone?: 'danger';
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'interactive flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2 text-left disabled:opacity-60',
        tone === 'danger'
          ? 'border-red-200 bg-red-50/60 text-red-700 hover:bg-red-50'
          : 'border-neutral-200 bg-white text-neutral-800 hover:border-[var(--color-warm-border)] hover:bg-[var(--color-muted-bg)]',
      )}
    >
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        <span className={cn('block text-[11px]', tone === 'danger' ? 'text-red-500' : 'text-neutral-400')}>
          {hint}
        </span>
      </span>
      <ChevronIcon className={cn('size-4 shrink-0', tone === 'danger' ? 'text-red-400' : 'text-neutral-300')} />
    </button>
  );
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
    </svg>
  );
}
