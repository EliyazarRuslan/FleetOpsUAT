'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';

interface FailedJobControlProps {
  busy: boolean;
  failing: boolean;
  onFailed: (reason: string) => void;
}

/**
 * Failed Job — the Open Rental escape hatch (no-show, rejection at the door)
 * with its inline confirm + optional reason (mirrors the planner's FAILED
 * tick, which asks for a reason). Marks the visit FAILED and releases the CCR.
 */
export default function FailedJobControl({ busy, failing, onFailed }: FailedJobControlProps) {
  const [confirmingFail, setConfirmingFail] = useState(false);
  const [failReason, setFailReason] = useState('');
  if (!confirmingFail) {
    return (
      <Button
        type="button"
        size="lg"
        variant="danger"
        disabled={busy}
        className="w-full text-mobile-body font-semibold"
        onClick={() => setConfirmingFail(true)}
      >
        Failed Job
      </Button>
    );
  }
  return (
    <div className="chip-danger flex flex-col gap-2 rounded-lg px-3 py-3">
      <p className="text-mobile-support">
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
        className="min-h-12 w-full rounded-lg border border-[var(--color-warm-border)] bg-white px-3 text-mobile-body text-[var(--color-charcoal)] placeholder:text-neutral-400 focus:border-[var(--color-primary)] focus:outline-none"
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
  );
}
