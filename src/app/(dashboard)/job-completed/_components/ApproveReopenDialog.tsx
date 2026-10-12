'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';

export interface ReopenTarget {
  id: string;
  vehicleNumber: string | null;
  reopenRequestedBy: string | null;
}

interface ApproveReopenDialogProps {
  target: ReopenTarget | null;
  onClose: () => void;
  /** Called after a successful approval so the parent can refetch the list. */
  onApproved: () => void;
}

async function postApproveReopen(id: string): Promise<void> {
  const res = await fetch(`/api/detailing/completed/${id}/approve-reopen`, { method: 'POST' });
  if (!res.ok) {
    const failed = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(failed?.error ?? 'Failed to approve reopen request');
  }
  const json = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;
  if (!json?.success) throw new Error(json?.error ?? 'Failed to approve reopen request');
}

/** Confirmation dialog for approving a CCR/SRT reopen request on a completed job. */
export default function ApproveReopenDialog({ target, onClose, onApproved }: ApproveReopenDialogProps) {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    if (isPending) return;
    setError(null);
    onClose();
  };

  const handleApprove = async () => {
    if (!target) return;
    setIsPending(true);
    setError(null);
    try {
      await postApproveReopen(target.id);
      onApproved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to approve reopen request');
    } finally {
      setIsPending(false);
    }
  };

  return (
    <Modal
      open={target !== null}
      onClose={handleClose}
      size="sm"
      title={modalTitle('Approve reopen', target?.vehicleNumber)}
      description="The job moves back to In Progress and leaves the completed list."
      footer={
        <ModalFooter primaryLabel="Approve" onPrimary={() => void handleApprove()} loading={isPending} onCancel={handleClose} />
      }
    >
      {target && (
        <>
          <p className="text-sm text-neutral-600">
            Requested by <span className="font-medium text-charcoal">{target.reopenRequestedBy ?? '—'}</span>
          </p>
          {error && (
            <p role="alert" className="mt-3 rounded-lg border border-[var(--color-danger)]/30 bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">
              {error}
            </p>
          )}
        </>
      )}
    </Modal>
  );
}
