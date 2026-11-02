'use client';

import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import type { UserRow } from '../_lib/types';

interface DeactivateUserDialogProps {
  target: UserRow | null;
  onClose: () => void;
  onConfirm: (newStatus: 'active' | 'inactive') => void;
  isPending: boolean;
  error: string | null | undefined;
}

/** Confirmation dialog for deactivating or reactivating a user account. */
export default function DeactivateUserDialog({
  target,
  onClose,
  onConfirm,
  isPending,
  error,
}: DeactivateUserDialogProps) {
  const isOpen = target !== null;
  const deactivating = target?.status === 'active';
  const nextStatus: 'active' | 'inactive' = deactivating ? 'inactive' : 'active';

  return (
    <Dialog
      isOpen={isOpen}
      onClose={isPending ? () => {} : onClose}
      variant="modal"
      ariaLabel={deactivating ? 'Deactivate user' : 'Reactivate user'}
      blockBackdropClose={isPending}
    >
      {target && (
        <div className="p-6">
          <div className="flex items-start gap-3">
            <div className={`flex size-10 shrink-0 items-center justify-center rounded-full ${deactivating ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]' : 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'}`}>
              <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                {deactivating ? (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                )}
              </svg>
            </div>
            <div className="flex-1">
              <h3 className="text-base font-semibold text-ink">
                {deactivating ? 'Deactivate user?' : 'Reactivate user?'}
              </h3>
              <p className="mt-1 text-xs text-neutral-600">
                {deactivating
                  ? 'The user will be blocked from signing in. Existing sessions remain until they expire (up to 8 hours).'
                  : 'The user will regain access and will be able to sign in again.'}
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-lg bg-neutral-50 p-3">
            <p className="text-xs font-semibold text-ink">{target.full_name}</p>
            <p className="text-xs text-neutral-500">{target.email}</p>
            <p className="mt-1 text-xs text-neutral-500">Role: {target.role.replace(/_/g, ' ')}</p>
          </div>

          {error && (
            <p className="mt-3 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">
              {error}
            </p>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isPending}
            >
              Cancel
            </Button>
            <button
              type="button"
              onClick={() => onConfirm(nextStatus)}
              disabled={isPending}
              className={`h-9 rounded-lg px-4 text-xs font-semibold text-white disabled:opacity-60 ${deactivating ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}
            >
              {isPending
                ? deactivating ? 'Deactivating…' : 'Reactivating…'
                : deactivating ? 'Deactivate' : 'Reactivate'}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
