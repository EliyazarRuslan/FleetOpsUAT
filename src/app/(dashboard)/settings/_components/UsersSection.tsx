'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';

import { ROLES, roleTone, type UserRow, type MeResponse } from '../_lib/types';
import { ErrorBanner, TableRowSkeleton, MobileCardSkeleton } from './skeletons';
import DeactivateUserDialog from './DeactivateUserDialog';

/** Users list with create/edit/deactivate flows. */
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed list/modal/form state; each modal flow (add/edit/deactivate) is independent
export default function UsersSection() {
  const queryClient = useQueryClient();
  // TODO: refactor to useReducer (7 useState — modal + user form + edit/deactivate flows)
  const [showAddUser, setShowAddUser] = useState(false);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('customer_service');
  const [password, setPassword] = useState('');
  const [statusTarget, setStatusTarget] = useState<UserRow | null>(null);
  const [editingUser, setEditingUser] = useState<UserRow | null>(null);

  const { data: meData } = useQuery<MeResponse>({
    queryKey: ['auth-me'],
    queryFn: async () => { const res = await fetch('/api/auth/me'); return res.json(); },
    staleTime: 5 * 60 * 1000,
  });
  const currentUserId = meData?.data?.id;

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: UserRow[]; error?: string }>({
    queryKey: ['settings-users'],
    queryFn: async () => { const res = await fetch('/api/settings/users'); return res.json(); },
  });

  const createUser = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/settings/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings-users'] }); setShowAddUser(false); setEmail(''); setFullName(''); setRole('customer_service'); setPassword(''); },
  });

  const updateUser = useMutation({
    mutationFn: async ({ id, payload }: { id: number; payload: Record<string, unknown> }) => {
      const res = await fetch(`/api/settings/users/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['settings-users'] }),
  });

  const users = data?.data ?? [];

  const errorMsg = isError
    ? (error instanceof Error ? error.message : 'Failed to load users')
    : data?.error ?? null;

  return (
    <SettingsSection
      eyebrow="Team"
      title="Users"
      description={
        isLoading && !data
          ? 'Manage teammates who can sign in to the Command Center.'
          : errorMsg
          ? 'Manage teammates who can sign in to the Command Center.'
          : `Manage teammates who can sign in to the Command Center · ${users.length} ${users.length === 1 ? 'user' : 'users'}`
      }
      actions={
        <Button onClick={() => setShowAddUser(true)} variant="primary">
          + Add User
        </Button>
      }
    >
      {errorMsg && !isLoading && (
        <ErrorBanner message={errorMsg} onRetry={() => refetch()} />
      )}

      {showAddUser && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-charcoal">Add New User</h3>
          <form onSubmit={(e) => {
            // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission
            e.preventDefault();
            createUser.mutate({ email, fullName, role, password });
          }} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0"><label htmlFor="new-user-email" className="label-th">Email *</label><input id="new-user-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20" required /></div>
            <div className="min-w-0"><label htmlFor="new-user-full-name" className="label-th">Full Name *</label><input id="new-user-full-name" type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20" required /></div>
            <div className="min-w-0"><label htmlFor="new-user-role" className="label-th">Role *</label><select id="new-user-role" value={role} onChange={(e) => setRole(e.target.value)} className="mt-1 h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-xs">{ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}</select></div>
            <div className="min-w-0"><label htmlFor="new-user-password" className="label-th">Password *</label><input id="new-user-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} className="mt-1 h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20" required /></div>
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowAddUser(false)}>Cancel</Button>
              <Button type="submit" disabled={createUser.isPending} loading={createUser.isPending}>Create User</Button>
            </div>
            {createUser.isError && <p className="col-span-full text-xs text-red-600">{createUser.error.message}</p>}
          </form>
        </div>
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div className="hidden md:block" aria-busy="true" aria-label="Loading users">
            {Array.from({ length: 6 }).map((_, i) => (
              <TableRowSkeleton key={i} cols={5} />
            ))}
          </div>
          <div className="md:hidden" aria-busy="true" aria-label="Loading users">
            {Array.from({ length: 5 }).map((_, i) => (
              <MobileCardSkeleton key={i} />
            ))}
          </div>
        </div>
      ) : users.length === 0 ? (
        <EmptyState
          title="No users yet"
          description="Add your first teammate to get started."
          action={
            <Button onClick={() => setShowAddUser(true)}>+ Add User</Button>
          }
        />
      ) : (
      <div className="card overflow-hidden p-0">
        {/* Desktop / Tablet table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-neutral-50/80">
                <th className="px-4 py-3 text-left label-th">Name</th>
                <th className="px-4 py-3 text-left label-th">Email</th>
                <th className="px-4 py-3 text-left label-th">Role</th>
                <th className="px-4 py-3 text-left label-th">Status</th>
                <th className="px-4 py-3 text-left label-th">Last Login</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-neutral-50/50">
                  <td className="px-4 py-2.5 font-semibold text-charcoal">{u.full_name}</td>
                  <td className="px-4 py-2.5 text-neutral-600">{u.email}</td>
                  <td className="px-4 py-2.5">
                    <select value={u.role} onChange={(e) => updateUser.mutate({ id: u.id, payload: { role: e.target.value } })} className="h-9 sm:h-7 rounded-md border border-neutral-200 bg-white px-1.5 text-xs">
                      {ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-2.5">
                    <button
                      onClick={() => setStatusTarget(u)}
                      disabled={currentUserId === u.id}
                      title={currentUserId === u.id ? 'You cannot change your own status' : u.status === 'active' ? 'Deactivate user' : 'Reactivate user'}
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-60 ${u.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}
                    >
                      {u.status}
                    </button>
                  </td>
                  {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                  <td className="px-4 py-2.5 text-neutral-500" suppressHydrationWarning>{u.last_login_at ? new Date(u.last_login_at).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="md:hidden divide-y divide-neutral-100">
          {users.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => setEditingUser(u)}
              className="w-full px-4 py-3 text-left hover:bg-neutral-50/50 transition-colors"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-charcoal text-sm">{u.full_name}</p>
                  <p className="text-xs text-neutral-500 truncate">{u.email}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${u.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                  {u.status}
                </span>
              </div>
              <div className="flex items-center gap-2 mt-1.5 min-w-0">
                <StatusBadge tone={roleTone(u.role)} size="sm" className="shrink-0 capitalize">
                  {u.role.replace(/_/g, ' ')}
                </StatusBadge>
                <span className="text-xs text-neutral-400 truncate min-w-0" suppressHydrationWarning>
                  {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; parent already suppresses hydration warning */}
                  {u.last_login_at ? new Date(u.last_login_at).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never logged in'}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
      )}

      {/* Mobile user edit drawer */}
      <Dialog
        isOpen={editingUser !== null}
        onClose={() => setEditingUser(null)}
        variant="drawer-right"
        ariaLabel="Edit user"
      >
        {editingUser && (
          <div className="p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-charcoal">Edit User</h3>
              <button onClick={() => setEditingUser(null)} className="size-8 rounded-lg hover:bg-neutral-100 flex items-center justify-center">
                <svg className="size-4 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            <div className="rounded-lg bg-neutral-50 p-4 space-y-1">
              <p className="text-sm font-semibold text-charcoal">{editingUser.full_name}</p>
              <p className="text-xs text-neutral-500">{editingUser.email}</p>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="edit-user-role" className="label-th">Role</label>
                <select
                  id="edit-user-role"
                  value={editingUser.role}
                  onChange={(e) => {
                    const newRole = e.target.value;
                    updateUser.mutate(
                      { id: editingUser.id, payload: { role: newRole } },
                      { onSuccess: () => setEditingUser((prev) => prev ? { ...prev, role: newRole } : prev) },
                    );
                  }}
                  className="mt-1 h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs"
                >
                  {ROLES.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}
                </select>
              </div>

              <div>
                <span className="label-th">Status</span>
                <button
                  onClick={() => { setStatusTarget(editingUser); setEditingUser(null); }}
                  disabled={currentUserId === editingUser.id}
                  className={`mt-1 h-9 w-full rounded-lg text-xs font-semibold text-white disabled:opacity-50 ${editingUser.status === 'active' ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}
                >
                  {editingUser.status === 'active' ? 'Deactivate User' : 'Reactivate User'}
                </button>
                {currentUserId === editingUser.id && <p className="text-xs text-neutral-400 mt-1">You cannot change your own status</p>}
              </div>

              <div className="pt-2 space-y-1 text-xs text-neutral-500">
                {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                <div className="flex justify-between"><span>Last login</span><span suppressHydrationWarning>{editingUser.last_login_at ? new Date(editingUser.last_login_at).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never'}</span></div>
                {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                <div className="flex justify-between"><span>Created</span><span suppressHydrationWarning>{new Date(editingUser.created_at).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' })}</span></div>
              </div>
            </div>
          </div>
        )}
      </Dialog>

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
