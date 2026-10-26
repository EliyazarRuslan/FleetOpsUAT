'use client';

import ConfirmDialog from '@/components/ui/ConfirmDialog';
import type { UserRow } from '../_lib/types';

interface DeactivateUserDialogProps {
  target: UserRow | null;
  onClose: () => void;
  onConfirm: (newStatus: 'active' | 'inactive') => void;
  isPending: boolean;
  error: string | null | undefined;
}

/** Confirmation for deactivating (danger) or reactivating a user account. */
export default function DeactivateUserDialog({
  target,
  onClose,
  onConfirm,
  isPending,
  error,
}: DeactivateUserDialogProps) {
  const deactivating = target?.status === 'active';
  return (
    <ConfirmDialog
      open={target !== null}
      onClose={isPending ? () => {} : onClose}
      onConfirm={() => onConfirm(deactivating ? 'inactive' : 'active')}
      variant={deactivating ? 'danger' : 'info'}
      title={deactivating ? 'Deactivate user?' : 'Reactivate user?'}
      description={
        deactivating
          ? 'The user will be blocked from signing in. Existing sessions remain until they expire (up to 8 hours).'
          : 'The user will regain access and will be able to sign in again.'
      }
      confirmLabel={deactivating ? 'Deactivate user' : 'Reactivate user'}
      loading={isPending}
    >
      {target && (
        <div className="rounded-lg bg-neutral-50 p-3">
          <p className="text-xs font-semibold text-charcoal">{target.full_name}</p>
          <p className="text-xs text-neutral-500">{target.email}</p>
          <p className="mt-1 text-xs text-neutral-500">Role: {target.role.replace(/_/g, ' ')}</p>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-md bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
