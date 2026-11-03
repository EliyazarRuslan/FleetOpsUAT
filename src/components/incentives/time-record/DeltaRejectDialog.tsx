'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';

/**
 * Reason prompt before rejecting a PENDING claim delta (the top-up raised when
 * a claim was amended after approval). The reason is shown to the runner, so
 * it is required. The parent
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
    <Modal
      open={deltaId != null}
      onClose={onClose}
      size="sm"
      title="Reject claim delta"
      description="The original claim stays as approved; only the top-up is refused."
      dirty={trimmed !== ''}
      footer={
        <ModalFooter
          primaryLabel="Reject delta"
          primaryVariant="danger"
          loading={loading}
          disabled={!trimmed}
          primaryTitle={trimmed ? undefined : 'Give a reason first'}
          onPrimary={() => deltaId != null && onConfirm(deltaId, trimmed)}
        />
      }
    >
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-neutral-600">Reason (shown to the runner)</span>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={4}
          maxLength={500}
          placeholder="e.g. Second car is not on the job sheet — please raise a new job."
          className="w-full resize-y rounded-md border border-[var(--color-warm-border)] bg-surface-raised p-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        />
      </label>
    </Modal>
  );
}
