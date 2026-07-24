'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';

import { humanizeRole, type UserRow, type MeResponse } from '../_lib/types';
import { useSettingsUsers } from '../_lib/useSettingsUsers';
import { displayName, userRoles } from './userDisplay.helpers';
import { ErrorBanner, TableRowSkeleton, MobileCardSkeleton } from './skeletons';
import DeactivateUserDialog from './DeactivateUserDialog';
import ResetPasswordDialog from './ResetPasswordDialog';
import SetPinDialog from './SetPinDialog';
import EditUserDialog, { type EditUserPayload } from './EditUserDialog';
import AddUserForm from './AddUserForm';
import UsersList from './UsersList';
import MobileUserSheet from './MobileUserSheet';

/** Users list with create/edit/deactivate/reset/set-PIN flows. */
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed list/modal/form state; each modal flow is independent
export default function UsersSection() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [showAddUser, setShowAddUser] = useState(false);
  // Modal targets
  const [statusTarget, setStatusTarget] = useState<UserRow | null>(null);
  const [editTarget, setEditTarget] = useState<UserRow | null>(null);
  const [pinTarget, setPinTarget] = useState<UserRow | null>(null);
  const [pinDone, setPinDone] = useState(false);
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [resetDone, setResetDone] = useState(false);
  // Mobile action sheet
  const [mobileTarget, setMobileTarget] = useState<UserRow | null>(null);

  const { data: meData } = useQuery<MeResponse>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Not authenticated');
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });
  const currentUserId = meData?.data?.id;

  const { data, isLoading, isError, error, refetch } = useSettingsUsers();

  const createUser = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/settings/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings-users'] }); setShowAddUser(false); },
  });

  const updateUser = useMutation({
    mutationFn: async ({ id, payload }: { id: number; payload: Record<string, unknown> }) => {
      const res = await fetch(`/api/settings/users/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['settings-users'] }),
  });

  const resetPassword = useMutation({
    mutationFn: async ({ id, password, requireChange }: { id: number; password: string; requireChange: boolean }) => {
      const res = await fetch(`/api/settings/users/${id}/reset-password`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, requireChange }),
      });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => { setResetDone(true); queryClient.invalidateQueries({ queryKey: ['settings-users'] }); },
  });

  const setUserPin = useMutation({
    mutationFn: async ({ id, pin }: { id: number; pin: string }) => {
      const res = await fetch(`/api/settings/users/${id}/set-pin`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => { setPinDone(true); queryClient.invalidateQueries({ queryKey: ['settings-users'] }); },
  });

  const users = useMemo(() => data?.data ?? [], [data]);
  const errorMsg = isError
    ? (error instanceof Error ? error.message : 'Failed to load users')
    : data?.error ?? null;

  const filteredUsers = useMemo(() => {
    const needle = search.trim().toUpperCase();
    if (!needle) return users;
    return users.filter((u) => {
      const roleLabels = userRoles(u).map(humanizeRole).join(' ');
      return `${displayName(u)} ${u.email} ${roleLabels}`.toUpperCase().includes(needle);
    });
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); memo recomputes when users/search change
  }, [users, search]);

  const openEdit = (u: UserRow) => { updateUser.reset(); setEditTarget(u); };
  const openPin = (u: UserRow) => { setPinDone(false); setUserPin.reset(); setPinTarget(u); };
  const openReset = (u: UserRow) => { setResetDone(false); resetPassword.reset(); setResetTarget(u); };

  return (
    <SettingsSection
      eyebrow="Team"
      title="Users"
      description={
        isLoading && !data
          ? 'Manage teammates who can sign in to the Command Center.'
          : errorMsg
          ? 'Manage teammates who can sign in to the Command Center.'
          : `Manage teammates who can sign in to the Command Center · ${
              search.trim() ? `${filteredUsers.length} of ${users.length}` : users.length
            } ${users.length === 1 ? 'user' : 'users'}`
      }
      actions={<Button onClick={() => setShowAddUser(true)} variant="primary">+ Add User</Button>}
      toolbar={
        <div className="w-full sm:max-w-xs">
          <Input
            inputSize="sm"
            placeholder="Search by name, email, or role"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search users"
          />
        </div>
      }
    >
      {errorMsg && !isLoading && <ErrorBanner message={errorMsg} onRetry={() => refetch()} />}

      {showAddUser && (
        <AddUserForm
          onSubmit={(payload) => createUser.mutate(payload)}
          onCancel={() => setShowAddUser(false)}
          isPending={createUser.isPending}
          error={createUser.isError ? createUser.error.message : null}
        />
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div className="hidden md:block" aria-busy="true" aria-label="Loading users">
            {Array.from({ length: 6 }).map((_, i) => <TableRowSkeleton key={i} cols={6} />)}
          </div>
          <div className="md:hidden" aria-busy="true" aria-label="Loading users">
            {Array.from({ length: 5 }).map((_, i) => <MobileCardSkeleton key={i} />)}
          </div>
        </div>
      ) : users.length === 0 ? (
        <EmptyState
          title="No users yet"
          description="Add your first teammate to get started."
          action={<Button onClick={() => setShowAddUser(true)}>+ Add User</Button>}
        />
      ) : filteredUsers.length === 0 ? (
        <EmptyState
          title={`No matches for “${search.trim()}”`}
          description="Try a different name, email, or role."
        />
      ) : (
        <UsersList
          users={filteredUsers}
          currentUserId={currentUserId}
          onEdit={openEdit}
          onSetPin={openPin}
          onResetPassword={openReset}
          onChangeStatus={setStatusTarget}
          onMobileSelect={setMobileTarget}
        />
      )}

      <MobileUserSheet
        target={mobileTarget}
        onClose={() => setMobileTarget(null)}
        currentUserId={currentUserId}
        onEdit={(u) => { setMobileTarget(null); openEdit(u); }}
        onSetPin={(u) => { setMobileTarget(null); openPin(u); }}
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
        error={updateUser.isError ? updateUser.error?.message : null}
      />

      <SetPinDialog
        key={pinTarget?.id ?? 'set-pin-none'}
        target={pinTarget}
        onClose={() => { setPinTarget(null); setUserPin.reset(); setPinDone(false); }}
        onSubmit={(p) => { if (pinTarget) setUserPin.mutate({ id: pinTarget.id, pin: p }); }}
        isPending={setUserPin.isPending}
        error={setUserPin.isError ? setUserPin.error?.message : null}
        done={pinDone}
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
        error={updateUser.isError ? updateUser.error?.message : null}
      />
    </SettingsSection>
  );
}
