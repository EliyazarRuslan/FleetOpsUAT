'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { formatRelative } from '@/lib/mobile/format';
import type { RecoveryDto } from '@/lib/mobile/types';
import { cn } from '@/lib/utils';

interface MemberActionsSheetProps {
  recovery: RecoveryDto | null;
  /** The week's "Nombor 1 SRT" — where a hand-back goes. Null = none nominated. */
  lead: { name: string; mobileUserId: string } | null;
  onClose: () => void;
  /** Open the job form and work it. */
  onOpenJob: () => void;
  /** Fired after the hand-back lands — parent toasts + refreshes. */
  onReturned: (leadName: string) => void;
}

/**
 * No. 2/3 SRT decision sheet — opens when a non-lead SRT taps a breakdown
 * card they hold. Two calls: open the job and work it, or hand it back to
 * the No. 1 SRT with the reason they cannot perform it (RECOVERY_RETURNED
 * on the job's Journey; the No. 1 decides what happens next).
 */
export default function MemberActionsSheet({
  recovery,
  lead,
  onClose,
  onOpenJob,
  onReturned,
}: MemberActionsSheetProps) {
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- parent owns the cache: onReturned invalidates ['mobile-recoveries'] + ['mobile-assignments'] on the Recoveries page
  const { mutate: returnJob, isPending } = useMutation({
    mutationFn: (payload: { mobileUserId: string; reason: string }) =>
      mobileApi.post(`/api/mobile/recoveries/${recovery?.id}/assign`, payload),
    onSuccess: () => {
      onReturned(lead?.name ?? 'No. 1 SRT');
      handleClose();
    },
    onError: (err: unknown) => {
      setServerError(err instanceof MobileApiError ? err.message : 'Could not return the job');
    },
  });

  function handleClose() {
    setReturning(false);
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
      ariaLabel="Your recovery job actions"
      blockBackdropClose={isPending}
      header={
        <div>
          <p className="text-base font-semibold text-neutral-900">{title}</p>
          <p className="mt-0.5 text-xs text-neutral-500">
            Your job — open it, or return it to the No. 1 SRT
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
        </div>

        {!returning ? (
          /* ── Action menu ── */
          <div className="flex flex-col gap-2">
            <ActionRow
              label="Open job"
              hint="Work this job — opening starts it"
              onClick={() => {
                handleClose();
                onOpenJob();
              }}
            />
            <ActionRow
              label="Cannot perform"
              hint={
                lead
                  ? `Return the job to ${lead.name} (No. 1 SRT) with a reason`
                  : 'No No. 1 SRT nominated this week — ask the CCE to set one'
              }
              tone="danger"
              disabled={!lead}
              onClick={() => setReturning(true)}
            />
          </div>
        ) : (
          /* ── Reason step ── */
          <div className="flex flex-col gap-3">
            <label className="text-xs font-semibold uppercase tracking-[0.08em] text-neutral-500">
              Why can&apos;t you perform this job?
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={500}
                autoFocus
                placeholder="e.g. currently on another recovery at Jurong"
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
                  setReturning(false);
                  setReason('');
                  setServerError(null);
                }}
              >
                Back
              </Button>
              <Button
                variant="danger"
                size="md"
                className="flex-1"
                type="button"
                loading={isPending}
                disabled={isPending || !lead || reason.trim().length === 0}
                onClick={() => {
                  if (!lead) return;
                  setServerError(null);
                  returnJob({ mobileUserId: lead.mobileUserId, reason: reason.trim() });
                }}
              >
                Return to No. 1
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
