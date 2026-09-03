'use client';

import type { Dispatch, SetStateAction } from 'react';

import type { UserRow } from '../_lib/types';
import DeactivateUserDialog from './DeactivateUserDialog';
import ResetPasswordDialog from './ResetPasswordDialog';
import EditUserDialog, { type EditUserPayload } from './EditUserDialog';
import MobileUserSheet from './MobileUserSheet';
import type { UsersMutations } from './useUsersMutations';

interface UsersDialogsProps {
  currentUserId: number | undefined;
  mobileTarget: UserRow | null;
  setMobileTarget: Dispatch<SetStateAction<UserRow | null>>;
  editTarget: UserRow | null;
  setEditTarget: Dispatch<SetStateAction<UserRow | null>>;
  resetTarget: UserRow | null;
  setResetTarget: Dispatch<SetStateAction<UserRow | null>>;
  resetDone: boolean;
  setResetDone: Dispatch<SetStateAction<boolean>>;
  statusTarget: UserRow | null;
  setStatusTarget: Dispatch<SetStateAction<UserRow | null>>;
  /** Open the edit dialog for a user (resets the update mutation first). */
  openEdit: (u: UserRow) => void;
  /** Open the reset-password dialog for a user (clears prior result first). */
  openReset: (u: UserRow) => void;
  updateUser: UsersMutations['updateUser'];
  resetPassword: UsersMutations['resetPassword'];
}

/** The Users section's modal layer: mobile action sheet plus the edit,
 *  reset-password and (de)activate dialogs. State stays in UsersSection. */
export default function UsersDialogs({
  currentUserId,
  mobileTarget,
  setMobileTarget,
  editTarget,
  setEditTarget,
  resetTarget,
  setResetTarget,
  resetDone,
  setResetDone,
  statusTarget,
  setStatusTarget,
  openEdit,
  openReset,
  updateUser,
  resetPassword,
}: UsersDialogsProps) {
  const updateError = updateUser.isError ? updateUser.error?.message : null;

  return (
    <>
      <MobileUserSheet
        target={mobileTarget}
        onClose={() => setMobileTarget(null)}
        currentUserId={currentUserId}
        onEdit={(u) => { setMobileTarget(null); openEdit(u); }}
        onResetPassword={(u) => { setMobileTarget(null); openReset(u); }}
        onChangeStatus={(u) => { setStatusTarget(u); setMobileTarget(null); }}
      />

      <EditUserDialog
        key={editTarget?.id ?? 'edit-user-none'}
        target={editTarget}
        onClose={() => { setEditTarget(null); updateUser.reset(); }}
        selfEdit={editTarget != null && currentUserId === editTarget.id}
        onSubmit={(payload: EditUserPayload) => {
          if (!editTarget) return;
          updateUser.mutate(
            { id: editTarget.id, payload: { ...payload } },
            { onSuccess: () => setEditTarget(null) },
          );
        }}
        isPending={updateUser.isPending}
        error={updateError}
      />

      <ResetPasswordDialog
        key={resetTarget?.id ?? 'reset-pw-none'}
        target={resetTarget}
        onClose={() => { setResetTarget(null); resetPassword.reset(); setResetDone(false); }}
        onSubmit={(password, requireChange) => {
          if (!resetTarget) return;
          resetPassword.mutate({ id: resetTarget.id, password, requireChange });
        }}
        isPending={resetPassword.isPending}
        error={resetPassword.isError ? resetPassword.error?.message : null}
        done={resetDone}
      />

      <DeactivateUserDialog
        target={statusTarget}
        onClose={() => setStatusTarget(null)}
        onConfirm={(newStatus) => {
          if (!statusTarget) return;
          updateUser.mutate(
            { id: statusTarget.id, payload: { status: newStatus } },
            { onSuccess: () => setStatusTarget(null) },
          );
        }}
        isPending={updateUser.isPending}
        error={updateError}
      />
    </>
  );
}
