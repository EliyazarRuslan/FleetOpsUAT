'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import SearchInput from '@/components/ui/SearchInput';
import { usePageParam, useUrlState } from '@/hooks/useUrlState';
import { useSearchQuery } from '@/hooks/useSearchQuery';
import SettingsSection from '@/components/settings/SettingsSection';

import type { UserRow } from '../_lib/types';
import { ErrorBanner } from './skeletons';
import UserFormDialog from './UserFormDialog';
import UsersListBody from './UsersListBody';
import UsersDialogs from './UsersDialogs';
import { useUsersMutations } from './useUsersMutations';
import { useUsersDirectory, type UsersDirectory } from './useUsersDirectory';

const BASE_DESCRIPTION = 'Manage teammates who can sign in to the Command Center.';

/** Header copy — plain description while loading/errored, with a live count otherwise. */
function usersDescription(
  { showSkeleton, errorMsg, users, filteredUsers }: UsersDirectory,
  search: string,
): string {
  if (showSkeleton) return BASE_DESCRIPTION;
  if (errorMsg) return BASE_DESCRIPTION;
  return `Manage teammates who can sign in to the Command Center · ${
    search.trim() ? `${filteredUsers.length} of ${users.length}` : users.length
  } ${users.length === 1 ? 'user' : 'users'}`;
}

/** Users list with create/edit/deactivate/reset-password flows. */
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed list/modal/form state; each modal flow is independent
export default function UsersSection() {
  // Search text and page live in the URL (?section=users&q=…&page=2).
  const { params, setParams } = useUrlState();
  const [page, setPage] = usePageParam();
  const search = useSearchQuery({
    initial: params.get('q') ?? '',
    plate: false,
    onCommit: (q) => setParams({ q, page: null }),
  });
  const [showAddUser, setShowAddUser] = useState(false);
  // Modal targets
  const [statusTarget, setStatusTarget] = useState<UserRow | null>(null);
  const [editTarget, setEditTarget] = useState<UserRow | null>(null);
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [resetDone, setResetDone] = useState(false);
  // Mobile action sheet
  const [mobileTarget, setMobileTarget] = useState<UserRow | null>(null);

  const directory = useUsersDirectory(search.query, page);
  const { createUser, updateUser, resetPassword } = useUsersMutations({
    onCreated: () => setShowAddUser(false),
    onPasswordReset: () => setResetDone(true),
  });

  const openEdit = (u: UserRow) => { updateUser.reset(); setEditTarget(u); };
  const openReset = (u: UserRow) => { setResetDone(false); resetPassword.reset(); setResetTarget(u); };

  return (
    <SettingsSection
      eyebrow="Team"
      title="Users"
      description={usersDescription(directory, search.query)}
      actions={<Button onClick={() => setShowAddUser(true)} variant="primary">+ Add User</Button>}
      toolbar={
        <div className="w-full sm:max-w-xs">
          <SearchInput
            inputSize="sm"
            placeholder="Search by name, email, or role"
            value={search.input}
            onChange={(e) => search.onChange(e.target.value)}
            onClear={search.clear}
            aria-label="Search users"
          />
        </div>
      }
    >
      {directory.errorMsg && !directory.isLoading && (
        <ErrorBanner message={directory.errorMsg} onRetry={() => directory.refetch()} />
      )}

      {showAddUser && (
        <UserFormDialog
          open
          target={null}
          onClose={() => { setShowAddUser(false); createUser.reset(); }}
          onSubmit={(payload) =>
            createUser.mutate({ ...payload, lastName: payload.lastName || undefined, phone: payload.phone || undefined })}
          isPending={createUser.isPending}
          error={createUser.isError ? createUser.error.message : null}
        />
      )}

      <UsersListBody
        directory={directory}
        search={search.query}
        onClearSearch={search.clear}
        onPage={setPage}
        onAddUser={() => setShowAddUser(true)}
        onEdit={openEdit}
        onResetPassword={openReset}
        onChangeStatus={setStatusTarget}
        onMobileSelect={setMobileTarget}
      />

      <UsersDialogs
        currentUserId={directory.currentUserId}
        mobileTarget={mobileTarget}
        setMobileTarget={setMobileTarget}
        editTarget={editTarget}
        setEditTarget={setEditTarget}
        resetTarget={resetTarget}
        setResetTarget={setResetTarget}
        resetDone={resetDone}
        setResetDone={setResetDone}
        statusTarget={statusTarget}
        setStatusTarget={setStatusTarget}
        openEdit={openEdit}
        openReset={openReset}
        updateUser={updateUser}
        resetPassword={resetPassword}
      />
    </SettingsSection>
  );
}
