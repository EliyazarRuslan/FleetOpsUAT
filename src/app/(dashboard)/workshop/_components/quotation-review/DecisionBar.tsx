'use client';

import { useId, useState } from 'react';
import Button from '@/components/ui/Button';
import { rejectReasonError } from './reviewModel';

interface DecisionBarProps {
  /** Null when the user may decide; otherwise why not (tooltip + description). */
  blockedReason: string | null;
  approving: boolean;
  rejecting: boolean;
  error: string | null;
  onApprove: () => void;
  onReject: (reason: string) => void;
}

/** Approve / Reject (reason ≥ 5 characters) — the same routes the quotation card uses. */
export default function DecisionBar({ blockedReason, approving, rejecting, error, onApprove, onReject }: DecisionBarProps) {
  const hintId = useId();
  const [rejectOpen, setRejectOpen] = useState(false);
  const busy = approving || rejecting;
  return (
    <div className="space-y-3">
      {error && <p role="alert" className="rounded-md bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger-fg)]">{error}</p>}
      {rejectOpen ? (
        <RejectForm busy={busy} rejecting={rejecting} onCancel={() => setRejectOpen(false)} onReject={onReject} />
      ) : (
        <DecideButtons
          blockedReason={blockedReason}
          hintId={hintId}
          busy={busy}
          approving={approving}
          onApprove={onApprove}
          onReject={() => setRejectOpen(true)}
        />
      )}
    </div>
  );
}

interface DecideButtonsProps {
  blockedReason: string | null;
  hintId: string;
  busy: boolean;
  approving: boolean;
  onApprove: () => void;
  onReject: () => void;
}

function DecideButtons({ blockedReason, hintId, busy, approving, onApprove, onReject }: DecideButtonsProps) {
  const blocked = blockedReason !== null;
  const a11y = { title: blockedReason ?? undefined, 'aria-describedby': blocked ? hintId : undefined };
  return (
    <>
      {blocked && <p id={hintId} className="text-xs text-neutral-500">{blockedReason}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="command" size="sm" disabled={busy || blocked} onClick={onReject} {...a11y}>Reject</Button>
        <Button size="sm" loading={approving} disabled={busy || blocked} onClick={onApprove} {...a11y}>Approve</Button>
      </div>
    </>
  );
}

interface RejectFormProps {
  busy: boolean;
  rejecting: boolean;
  onCancel: () => void;
  onReject: (reason: string) => void;
}

function RejectForm({ busy, rejecting, onCancel, onReject }: RejectFormProps) {
  const reasonId = useId();
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const reasonError = touched ? rejectReasonError(reason) : null;
  const confirm = () => {
    setTouched(true);
    if (!rejectReasonError(reason)) onReject(reason.trim());
  };
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={reasonId} className="label-th">Reason for the vendor</label>
        <textarea
          id={reasonId}
          rows={3}
          value={reason}
          maxLength={1000}
          onChange={(e) => setReason(e.target.value)}
          onBlur={() => setTouched(true)}
          aria-invalid={reasonError ? true : undefined}
          aria-describedby={reasonError ? `${reasonId}-err` : undefined}
          className="mt-1 block w-full rounded-[var(--radius-md)] border border-[var(--color-warm-border)] px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-charcoal aria-[invalid=true]:border-[var(--color-danger)]"
          placeholder="What should the vendor change?"
        />
        {reasonError && <p id={`${reasonId}-err`} className="mt-1 text-xs text-[var(--status-danger-fg)]">{reasonError}</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="command" size="sm" disabled={busy} onClick={onCancel}>Cancel</Button>
        <Button variant="danger" size="sm" loading={rejecting} disabled={busy} onClick={confirm}>Confirm reject</Button>
      </div>
    </div>
  );
}
