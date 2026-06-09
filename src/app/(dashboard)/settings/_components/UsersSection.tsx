'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';

import { roleTone, humanizeRole, type UserRow, type MeResponse } from '../_lib/types';
import { ErrorBanner, TableRowSkeleton, MobileCardSkeleton } from './skeletons';
import DeactivateUserDialog from './DeactivateUserDialog';
import ResetPasswordDialog from './ResetPasswordDialog';
import SetPinDialog from './SetPinDialog';
import EditUserDialog, { type EditUserPayload } from './EditUserDialog';
import RolePicker from './RolePicker';

const inputCls =
  'mt-1 h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20';

const displayName = (u: UserRow): string =>
  u.full_name?.trim() || `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || u.email;

const onlyDigits = (v: string) => v.replace(/\D/g, '').slice(0, 4);

/** Users list with create/edit/deactivate/reset/set-PIN flows. */
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed list/modal/form state; each modal flow is independent
export default function UsersSection() {
  const queryClient = useQueryClient();
  const [showAddUser, setShowAddUser] = useState(false);
  // Add User form fields
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [roles, setRoles] = useState<string[]>(['customer_service']);
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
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
    queryFn: async () => { const res = await fetch('/api/auth/me'); return res.json(); },
    staleTime: 5 * 60 * 1000,
  });
  const currentUserId = meData?.data?.id;

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: UserRow[]; error?: string }>({
    queryKey: ['settings-users'],
    queryFn: async () => { const res = await fetch('/api/settings/users'); return res.json(); },
  });

  const resetAddForm = () => {
    setShowAddUser(false);
    setFirstName(''); setLastName(''); setEmail(''); setPhone('');
    setRoles(['customer_service']); setPassword(''); setPin('');
  };

  const createUser = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/settings/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings-users'] }); resetAddForm(); },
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

  const users = data?.data ?? [];
  const errorMsg = isError
    ? (error instanceof Error ? error.message : 'Failed to load users')
    : data?.error ?? null;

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
          : `Manage teammates who can sign in to the Command Center · ${users.length} ${users.length === 1 ? 'user' : 'users'}`
      }
      actions={<Button onClick={() => setShowAddUser(true)} variant="primary">+ Add User</Button>}
    >
      {errorMsg && !isLoading && <ErrorBanner message={errorMsg} onRetry={() => refetch()} />}

      {showAddUser && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-charcoal">Add New User</h3>
          {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form, TanStack mutation, no SSR submit */}
          <form onSubmit={(e) => {
            e.preventDefault();
            createUser.mutate({
              firstName: firstName.trim(),
              lastName: lastName.trim() || undefined,
              email: email.trim(),
              phone: phone.trim() || undefined,
              roles,
              password,
              ...(pin.length === 4 ? { pin } : {}),
            });
          }} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="min-w-0"><label htmlFor="new-first" className="label-th">First Name *</label><input id="new-first" type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={inputCls} required /></div>
            <div className="min-w-0"><label htmlFor="new-last" className="label-th">Last Name</label><input id="new-last" type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} className={inputCls} /></div>
            <div className="min-w-0"><label htmlFor="new-email" className="label-th">Email *</label><input id="new-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} required /></div>
            <div className="min-w-0"><label htmlFor="new-phone" className="label-th">Contact No</label><input id="new-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} /></div>
            <div className="min-w-0"><label htmlFor="new-password" className="label-th">Password *</label><input id="new-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} autoComplete="new-password" className={inputCls} required /></div>
            <div className="min-w-0"><label htmlFor="new-pin" className="label-th">Check-in PIN</label><input id="new-pin" type="text" inputMode="numeric" value={pin} onChange={(e) => setPin(onlyDigits(e.target.value))} maxLength={4} placeholder="4 digits (optional)" autoComplete="off" className={`${inputCls} tracking-[0.3em]`} /></div>
            <div className="min-w-0 sm:col-span-2 lg:col-span-3"><span className="label-th">Roles *</span><RolePicker value={roles} onChange={setRoles} disabled={createUser.isPending} /></div>
            <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={resetAddForm}>Cancel</Button>
              <Button type="submit" disabled={createUser.isPending} loading={createUser.isPending}>Create User</Button>
            </div>
            {createUser.isError && <p className="col-span-full text-xs text-red-600">{createUser.error.message}</p>}
          </form>
        </div>
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div className="hidden md:block" aria-busy="true" aria-label="Loading users">
            {Array.from({ length: 6 }).map((_, i) => <TableRowSkeleton key={i} cols={8} />)}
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
                <th className="px-4 py-3 text-left label-th">Contact</th>
                <th className="px-4 py-3 text-left label-th">PIN</th>
                <th className="px-4 py-3 text-left label-th">Last Login</th>
                <th className="px-4 py-3 text-right label-th">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-neutral-50/50">
                  <td className="px-4 py-2.5 font-semibold text-charcoal">{displayName(u)}</td>
                  <td className="px-4 py-2.5 text-neutral-600">{u.email}</td>
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => openEdit(u)}
                      title="Edit roles"
                      className="flex flex-wrap gap-1 rounded-md p-0.5 text-left hover:bg-neutral-100"
                    >
                      {(u.roles.length > 0 ? u.roles : [u.role]).map((r) => (
                        <StatusBadge key={r} tone={roleTone(r)} size="sm" className="capitalize">
                          {humanizeRole(r)}
                        </StatusBadge>
                      ))}
                    </button>
                  </td>
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => setStatusTarget(u)}
                      disabled={currentUserId === u.id}
                      title={currentUserId === u.id ? 'You cannot change your own status' : u.status === 'active' ? 'Deactivate user' : 'Reactivate user'}
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-60 ${u.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}
                    >
                      {u.status}
                    </button>
                  </td>
                  <td className="px-4 py-2.5 text-neutral-600">{u.phone || '—'}</td>
                  <td className="px-4 py-2.5">
                    {u.has_pin
                      ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">Set ✓</span>
                      : <span className="text-neutral-400">—</span>}
                  </td>
                  {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                  <td className="px-4 py-2.5 text-neutral-500" suppressHydrationWarning>{u.last_login_at ? new Date(u.last_login_at).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never'}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex gap-1.5">
                      <button type="button" onClick={() => openEdit(u)} className="rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-600 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)]" title="Edit user details">Edit</button>
                      <button type="button" onClick={() => openPin(u)} className="rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-600 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)]" title="Set check-in PIN">Set PIN</button>
                      <button type="button" onClick={() => openReset(u)} className="rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-600 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)]" title="Set a new password for this user">Reset password</button>
                    </div>
                  </td>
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
              onClick={() => setMobileTarget(u)}
              className="w-full px-4 py-3 text-left hover:bg-neutral-50/50 transition-colors"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-charcoal text-sm">{displayName(u)}</p>
                  <p className="text-xs text-neutral-500 truncate">{u.email}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${u.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                  {u.status}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 mt-1.5 min-w-0">
                {(u.roles.length > 0 ? u.roles : [u.role]).map((r) => (
                  <StatusBadge key={r} tone={roleTone(r)} size="sm" className="shrink-0 capitalize">
                    {humanizeRole(r)}
                  </StatusBadge>
                ))}
                {u.has_pin && <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">PIN ✓</span>}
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

      {/* Mobile action sheet — quick access to edit / PIN / password */}
      <Dialog
        isOpen={mobileTarget !== null}
        onClose={() => setMobileTarget(null)}
        variant="drawer-right"
        ariaLabel="User actions"
      >
        {mobileTarget && (
          <div className="p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-charcoal">User</h3>
              <button type="button" onClick={() => setMobileTarget(null)} className="size-8 rounded-lg hover:bg-neutral-100 flex items-center justify-center" aria-label="Close">
                <svg className="size-4 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            <div className="rounded-lg bg-neutral-50 p-4 space-y-1">
              <p className="text-sm font-semibold text-charcoal">{displayName(mobileTarget)}</p>
              <p className="text-xs text-neutral-500">{mobileTarget.email}</p>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {(mobileTarget.roles.length > 0 ? mobileTarget.roles : [mobileTarget.role]).map((r) => (
                  <StatusBadge key={r} tone={roleTone(r)} size="sm" className="capitalize">{humanizeRole(r)}</StatusBadge>
                ))}
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${mobileTarget.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{mobileTarget.status}</span>
                {mobileTarget.has_pin && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">PIN ✓</span>}
              </div>
              {mobileTarget.phone && <p className="text-xs text-neutral-500 pt-1">Contact: {mobileTarget.phone}</p>}
            </div>

            <div className="space-y-2">
              <Button variant="primary" className="w-full" onClick={() => { const u = mobileTarget; setMobileTarget(null); openEdit(u); }}>Edit Details</Button>
              <Button variant="outline" className="w-full" onClick={() => { const u = mobileTarget; setMobileTarget(null); openPin(u); }}>Set Check-in PIN</Button>
              <Button variant="outline" className="w-full" onClick={() => { const u = mobileTarget; setMobileTarget(null); openReset(u); }}>Reset Password</Button>
              <button
                type="button"
                onClick={() => { setStatusTarget(mobileTarget); setMobileTarget(null); }}
                disabled={currentUserId === mobileTarget.id}
                className={`h-9 w-full rounded-lg text-xs font-semibold text-white disabled:opacity-50 ${mobileTarget.status === 'active' ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}
              >
                {mobileTarget.status === 'active' ? 'Deactivate User' : 'Reactivate User'}
              </button>
              {currentUserId === mobileTarget.id && <p className="text-xs text-neutral-400">You cannot change your own status.</p>}
            </div>

            <div className="pt-2 space-y-1 text-xs text-neutral-500">
              {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
              <div className="flex justify-between"><span>Last login</span><span suppressHydrationWarning>{mobileTarget.last_login_at ? new Date(mobileTarget.last_login_at).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never'}</span></div>
              {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
              <div className="flex justify-between"><span>Created</span><span suppressHydrationWarning>{new Date(mobileTarget.created_at).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' })}</span></div>
            </div>
          </div>
        )}
      </Dialog>

      <EditUserDialog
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
