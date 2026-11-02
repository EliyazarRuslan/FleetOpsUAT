'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';

/**
 * Reason prompt before rejecting a PENDING claim delta (the top-up raised when
 * a claim was amended after approval). The reason is shown to the runner, so
 * it is required — same idiom as RunnerClaimsTab's reject dialog. The parent
 * keys this on the delta id so the draft resets on every open.
 */
export default function DeltaRejectDialog({
  deltaId,
  loading,
  onClose,
  onConfirm,
}: {
  deltaId: number | null;
  loading: boolean;
  onClose: () => void;
  onConfirm: (deltaId: number, reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const trimmed = reason.trim();
  return (
    <Dialog
      isOpen={deltaId != null}
      onClose={onClose}
      variant="modal"
      size="sm"
      header={<h2 className="text-base font-semibold text-ink">Reject claim delta</h2>}
    >
      <div className="space-y-4 px-6 py-5">
        <p className="text-sm text-neutral-600">The original claim stays as approved; only the top-up is refused. Reason is shown to the runner.</p>
        <textarea
          aria-label="Rejection reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={4}
          maxLength={500}
          placeholder="e.g. Second car is not on the job sheet — please raise a new job."
          className="w-full resize-y rounded-md border border-[var(--color-warm-border)] bg-surface-raised p-3 text-sm"
        />
        <div className="flex justify-end gap-2 border-t border-neutral-100 pt-4">
          <Button variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button
            variant="danger"
            loading={loading}
            disabled={loading || !trimmed}
            onClick={() => deltaId != null && onConfirm(deltaId, trimmed)}
            aria-label={`Confirm rejection of delta #${deltaId ?? ''}`}
          >
            Reject delta
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
