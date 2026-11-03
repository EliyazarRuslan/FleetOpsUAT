'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { cn } from '@/lib/utils';

/** Same floor/ceiling as the amend reason: detail_reason is NVARCHAR(500). */
const DETAIL_REASON_MIN = 10;
const DETAIL_REASON_MAX = 500;

interface DetailReasonSheetProps {
  open: boolean;
  /** The No. of Detail the CCR just picked (always above 1). */
  count: number;
  /** Existing reason when editing; '' on first entry. */
  initial: string;
  onCancel: () => void;
  onSave: (reason: string) => void;
}

/** "7 more characters needed" until the floor is met, then "23/500". */
function reasonCounter(trimmedLength: number): string {
  const missing = DETAIL_REASON_MIN - trimmedLength;
  if (missing > 0) return `${missing} more character${missing === 1 ? '' : 's'} needed`;
  return `${trimmedLength}/${DETAIL_REASON_MAX}`;
}

/**
 * Bottom sheet that asks the CCR what the extra details were whenever
 * No. of Detail goes above 1. The reason rides with the report so the
 * approver sees it on the claim card, the day receipt and the statement.
 * Mount only while open so each opening starts from `initial`.
 */
export default function DetailReasonSheet({ open, count, initial, onCancel, onSave }: DetailReasonSheetProps) {
  const [reason, setReason] = useState(initial);
  const trimmed = reason.trim();
  const reasonOk = trimmed.length >= DETAIL_REASON_MIN;

  return (
    <Dialog
      isOpen={open}
      onClose={onCancel}
      variant="sheet-bottom"
      className="max-h-[92dvh]"
      ariaLabelledBy="detail-reason-title"
      footer={
        <div className="flex gap-3">
          <Button type="button" variant="command" size="lg" className="flex-1" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" size="lg" className="flex-[2]" disabled={!reasonOk} onClick={() => onSave(trimmed)}>
            Save
          </Button>
        </div>
      }
    >
      <div className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-charcoal)] px-5 pb-5 pt-6 text-[var(--color-surface-raised)]">
        <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">
          No. of Detail
        </p>
        <h2 id="detail-reason-title" className="mt-1 text-2xl font-semibold tracking-tight">
          Extra details
        </h2>
        <p className="mt-2 text-sm text-neutral-300">
          You entered {count} details. Tell the approver what the extra details were.
        </p>
      </div>

      <div className="flex flex-col gap-1.5 px-5 py-5">
        <label htmlFor="detail-reason" className="label-th">What were the extra details?</label>
        <textarea
          id="detail-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={DETAIL_REASON_MAX}
          rows={3}
          placeholder="e.g. washed the replacement car and the customer's second vehicle"
          className={cn(
            'w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900',
            'placeholder:text-neutral-400 transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
          )}
        />
        <p
          className={cn('text-right text-mobile-label', reasonOk ? 'text-neutral-500' : 'text-[var(--color-warning)]')}
          aria-live="polite"
        >
          {reasonCounter(trimmed.length)}
        </p>
      </div>
    </Dialog>
  );
}
