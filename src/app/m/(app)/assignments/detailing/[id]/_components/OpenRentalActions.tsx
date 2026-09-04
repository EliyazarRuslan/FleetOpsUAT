import { useState } from 'react';
import Button from '@/components/ui/Button';
import { SaveButton } from './FooterActionButtons';
import type { FooterBodyProps } from './submitFooterProps';

type OpenRentalActionsProps = Pick<
  FooterBodyProps,
  | 'busy'
  | 'delivering'
  | 'delivered'
  | 'onDelivered'
  | 'openClose'
  | 'scopeCompleting'
  | 'scopeCompleted'
  | 'onScopeCompleted'
  | 'failing'
  | 'onFailed'
  | 'saving'
  | 'savedFlash'
  | 'onSave'
>;

/** Open Rental action set — Delivered records the milestone, Submit Job
 *  (unlocked by it) completes the visit and turns the planner scope green,
 *  and Failed Job is the escape hatch with its inline confirm + reason
 *  (mirrors the planner's FAILED tick, which asks for a reason). */
export default function OpenRentalActions({
  busy,
  delivering,
  delivered,
  onDelivered,
  openClose,
  scopeCompleting,
  scopeCompleted,
  onScopeCompleted,
  failing,
  onFailed,
  saving,
  savedFlash,
  onSave,
}: OpenRentalActionsProps) {
  const [confirmingFail, setConfirmingFail] = useState(false);
  const [failReason, setFailReason] = useState('');
  const actionLabel = openClose ? 'Delivered/Collected' : 'Delivered';
  return (
    <div className="flex flex-col gap-2">
      <SaveButton busy={busy} saving={saving} savedFlash={savedFlash} onSave={onSave} />
      <Button
        type="button"
        size="lg"
        loading={delivering}
        disabled={busy || delivered}
        className="w-full font-semibold uppercase tracking-[0.06em]"
        onClick={onDelivered}
      >
        {delivering ? 'Marking…' : delivered ? `${actionLabel} ✓` : actionLabel}
      </Button>
      <Button
        type="button"
        size="lg"
        loading={scopeCompleting}
        disabled={busy || !delivered || scopeCompleted}
        title={delivered ? 'Complete your job scope' : `Press ${actionLabel} first`}
        className="w-full font-semibold uppercase tracking-[0.06em]"
        onClick={onScopeCompleted}
      >
        {scopeCompleting ? 'Submitting…' : scopeCompleted ? 'Submitted ✓' : 'Submit Job'}
      </Button>
      {!delivered && !confirmingFail && (
        <Button
          type="button"
          size="lg"
          variant="danger"
          disabled={busy}
          className="w-full font-semibold uppercase tracking-[0.06em]"
          onClick={() => setConfirmingFail(true)}
        >
          Failed Job
        </Button>
      )}
      {!delivered && confirmingFail && (
        <div className="chip-danger flex flex-col gap-2 rounded-lg px-3 py-3">
          <p className="text-sm">
            Mark this job as FAILED? You are released from the job and the
            failure is logged permanently.
          </p>
          <label htmlFor="fail-reason" className="sr-only">
            Reason the job failed
          </label>
          <input
            id="fail-reason"
            type="text"
            value={failReason}
            maxLength={400}
            onChange={(e) => setFailReason(e.target.value)}
            placeholder="Reason — e.g. customer not around"
            disabled={failing}
            className="min-h-[40px] w-full rounded-lg border border-[var(--color-warm-border)] bg-white px-3 text-sm text-[var(--color-charcoal)] placeholder:text-neutral-400 focus:border-[var(--color-primary)] focus:outline-none"
          />
          <div className="flex gap-2">
            <Button
              type="button"
              size="lg"
              variant="secondary"
              disabled={failing}
              className="flex-1"
              onClick={() => setConfirmingFail(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="lg"
              variant="danger"
              loading={failing}
              disabled={busy}
              className="flex-1"
              onClick={() => onFailed(failReason.trim())}
            >
              Confirm Failed
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
