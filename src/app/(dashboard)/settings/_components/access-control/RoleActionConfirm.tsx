'use client';

import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { roleLabel, type RoleEntry } from '../../_lib/useRoles';

export interface PendingRoleAction {
  kind: 'delete' | 'hide';
  role: RoleEntry;
}

/** Confirmation for the role rail's delete / hide actions. */
export default function RoleActionConfirm({
  pending,
  onClose,
  onConfirm,
}: {
  pending: PendingRoleAction | null;
  onClose: () => void;
  onConfirm: (action: PendingRoleAction) => void;
}) {
  const label = pending ? roleLabel(pending.role) : '';
  const deleting = pending?.kind === 'delete';
  return (
    <ConfirmDialog
      open={pending !== null}
      onClose={onClose}
      onConfirm={() => {
        if (pending) onConfirm(pending);
      }}
      variant={deleting ? 'danger' : 'warning'}
      title={deleting ? `Delete role “${label}”?` : `Hide role “${label}”?`}
      description={
        deleting
          ? 'Its module access and field permissions are removed too. This cannot be undone.'
          : 'It disappears from Access Control and all role pickers. Users holding it keep their access; you can restore it anytime.'
      }
      confirmLabel={deleting ? 'Delete role' : 'Hide role'}
    />
  );
}
