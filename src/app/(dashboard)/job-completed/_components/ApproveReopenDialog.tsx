'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';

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

/** Confirmation dialog for approving a CCR/SRT reopen request on a completed job. */
export default function ApproveReopenDialog({
  target,
  onClose,
  onApproved,
}: ApproveReopenDialogProps) {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isOpen = target !== null;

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
      const res = await fetch(`/api/detailing/completed/${target.id}/approve-reopen`, {
        method: 'POST',
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error((j as { error?: string } | null)?.error ?? 'Failed to approve reopen request');
      }
      const json = await res.json().catch(() => null);
      if (!json?.success) {
        throw new Error(json?.error ?? 'Failed to approve reopen request');
      }
      onApproved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to approve reopen request');
    } finally {
      setIsPending(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={handleClose}
      variant="modal"
      size="sm"
      ariaLabel="Approve reopen"
      blockBackdropClose={isPending}
    >
      {target && (
        <div className="p-6">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]">
              <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
              </svg>
            </div>
            <div className="flex-1">
              <h3 className="text-base font-semibold text-ink">Approve reopen</h3>
              <p className="mt-1 text-xs text-neutral-600">
                The job will be moved back to In Progress and removed from the completed list.
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-lg bg-neutral-50 p-3">
            <p className="font-mono text-xs font-semibold text-ink">
              {target.vehicleNumber ?? '—'}
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              Requested by: {target.reopenRequestedBy ?? '—'}
            </p>
          </div>

          {error && (
            <p className="mt-3 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">
              {error}
            </p>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={handleClose} disabled={isPending}>
              Cancel
            </Button>
            <button
              type="button"
              onClick={() => void handleApprove()}
              disabled={isPending}
              className="h-9 rounded-lg bg-amber-600 px-4 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {isPending ? 'Approving…' : 'Approve'}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
