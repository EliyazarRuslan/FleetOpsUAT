'use client';

import RowActions from '@/components/ui/table/RowActions';

interface UserActionsMenuProps {
  /** Opens the Edit dialog — the one visible action. */
  onEdit: () => void;
  /** Opens the Reset password dialog. */
  onResetPassword: () => void;
  /** Toggles active↔inactive. */
  onChangeStatus: () => void;
  /** Disable the Change status item (e.g. acting on yourself). */
  changeStatusDisabled?: boolean;
  /** Label for the change-status item, reflecting the current status. */
  changeStatusLabel?: string;
  /** Render the change-status item red (deactivation). */
  changeStatusDanger?: boolean;
  /** Accessible label for the kebab trigger. */
  ariaLabel?: string;
}

/** User row actions: "Edit" plus a "⋮" menu (Reset password, change status). */
export default function UserActionsMenu({
  onEdit,
  onResetPassword,
  onChangeStatus,
  changeStatusDisabled = false,
  changeStatusLabel = 'Change status',
  changeStatusDanger = false,
  ariaLabel = 'More actions',
}: UserActionsMenuProps) {
  return (
    <RowActions
      ariaLabel={ariaLabel}
      primary={{ label: 'Edit', onClick: onEdit }}
      items={[
        { label: 'Reset password', onClick: onResetPassword },
        {
          label: changeStatusLabel,
          onClick: onChangeStatus,
          disabled: changeStatusDisabled,
          separated: true,
          // Deactivation is destructive (red); reactivating is not.
          danger: changeStatusDanger,
        },
      ]}
    />
  );
}
