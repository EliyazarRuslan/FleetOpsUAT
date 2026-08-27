'use client';

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component behind auth; no SEO surface

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import { humanizeRole, type MeResponse, type UserRow } from '../../_lib/types';
import { useRoles, roleLabel } from '../../_lib/useRoles';
import { useSettingsUsers } from '../../_lib/useSettingsUsers';
import { displayName, userRoles, formatLastLogin } from '../../_components/userDisplay.helpers';
import { UserAvatar } from '../../_components/userDisplay';
import ResetPasswordDialog from '../../_components/ResetPasswordDialog';

interface Draft {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  status: 'active' | 'inactive';
  roles: string[];
}

function draftOf(u: UserRow): Draft {
  return {
    firstName: u.first_name ?? '',
    lastName: u.last_name ?? '',
    email: u.email,
    phone: u.phone ?? '',
    status: u.status === 'active' ? 'active' : 'inactive',
    roles: userRoles(u),
  };
}

/** Card shell with a titled header band — GB CRM detail-page anatomy. */
function DetailCard({
  title,
  badge,
  actions,
  children,
  bodyClassName = 'p-6',
}: {
  title: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  bodyClassName?: string;
}) {
  return (
    <section className="card overflow-hidden p-0">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--color-warm-border)] px-6 py-4">
        <div className="flex items-center gap-2.5">
          <h2 className="text-base font-semibold text-charcoal">{title}</h2>
          {badge}
        </div>
        {actions}
      </header>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

const metaRow = 'flex items-center justify-between gap-3 py-2 text-xs';

export default function UserDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = Number(params.id);

  const { data, isLoading } = useSettingsUsers();
  const { roles: allRoles } = useRoles();
  const target = useMemo(
    () => data?.data?.find((u) => u.id === userId) ?? null,
    [data, userId],
  );

  const { data: meData } = useQuery<MeResponse>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Not authenticated');
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });
  const selfEdit = meData?.data?.id === userId;

  // Draft state seeds when the row first arrives; `key` remount on id change.
  const [draft, setDraft] = useState<Draft | null>(null);
  const effective = draft ?? (target ? draftOf(target) : null);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  const update = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch(`/api/settings/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings-users'] });
      setDraft(null);
    },
  });

  const resetPassword = useMutation({
    mutationFn: async ({ password, requireChange }: { password: string; requireChange: boolean }) => {
      const res = await fetch(`/api/settings/users/${userId}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, requireChange }),
      });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => { setResetDone(true); queryClient.invalidateQueries({ queryKey: ['settings-users'] }); },
  });

  if (isLoading && !data) {
    return (
      <div className="mx-auto max-w-6xl animate-pulse space-y-6 p-6">
        <div className="h-8 w-64 rounded-md bg-neutral-200/60" />
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="h-72 rounded-lg bg-neutral-200/40 lg:col-span-2" />
          <div className="h-72 rounded-lg bg-neutral-200/40" />
        </div>
      </div>
    );
  }

  if (!target || !effective) {
    return (
      <div className="mx-auto max-w-6xl p-6">
        <EmptyState
          title="User not found"
          description="This user may have been removed."
          action={<Button onClick={() => router.push('/settings?section=users')}>← Back to Users</Button>}
        />
      </div>
    );
  }

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft({ ...effective, [key]: value });

  const original = draftOf(target);
  const dirty = JSON.stringify(effective) !== JSON.stringify(original);
  const canSave =
    dirty &&
    effective.firstName.trim().length > 0 &&
    effective.email.trim().length > 0 &&
    effective.roles.length > 0 &&
    !update.isPending;

  const save = () =>
    update.mutate({
      firstName: effective.firstName.trim(),
      lastName: effective.lastName.trim(),
      email: effective.email.trim(),
      phone: effective.phone.trim(),
      roles: effective.roles,
      status: effective.status,
    });

  const removeRole = (r: string) => {
    if (effective.roles.length === 1) return;
    set('roles', effective.roles.filter((x) => x !== r));
  };

  const addableRoles = allRoles
    .filter((r) => !r.hidden && !effective.roles.includes(r.key))
    .map((r) => ({ value: r.key, label: roleLabel(r) }));

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <UserAvatar name={displayName(target)} />
          <div>
            <p className="label-th">Administration</p>
            <h1 className="text-xl font-bold text-charcoal">{displayName(target)}</h1>
            <p className="mt-0.5 text-sm text-neutral-500">
              {target.email}
              {userRoles(target).length > 0 && ` · ${userRoles(target).map(humanizeRole).join(', ')}`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <StatusBadge tone={target.status === 'active' ? 'success' : 'neutral'} className="capitalize">
            {target.status}
          </StatusBadge>
          <Link href="/settings?section=users">
            <Button variant="command" size="sm">← Back to Users</Button>
          </Link>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        {/* Left — profile fields */}
        <div className="space-y-6 lg:col-span-2">
          <DetailCard title="User Information">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="First Name"
                required
                value={effective.firstName}
                onChange={(e) => set('firstName', e.target.value)}
              />
              <Input
                label="Last Name"
                value={effective.lastName}
                onChange={(e) => set('lastName', e.target.value)}
              />
              <Input
                className="sm:col-span-2"
                label="Primary Email"
                required
                type="email"
                value={effective.email}
                onChange={(e) => set('email', e.target.value)}
              />
              <Input
                label="Mobile Phone"
                type="tel"
                value={effective.phone}
                onChange={(e) => set('phone', e.target.value)}
              />
            </div>
          </DetailCard>

          <DetailCard title="Account Information">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <span className="label-th">User Name</span>
                <p className="mt-1.5 flex h-9 items-center gap-1.5 truncate rounded-lg border border-neutral-200 bg-[var(--color-muted-bg)] px-3 text-sm text-neutral-500">
                  {target.email}
                  <svg className="size-3.5 shrink-0 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                  </svg>
                </p>
              </div>
              <div className="min-w-0">
                <Select
                  label="Status"
                  options={[
                    { value: 'active', label: 'Active' },
                    { value: 'inactive', label: 'Inactive' },
                  ]}
                  value={effective.status}
                  onChange={(e) => set('status', e.target.value as 'active' | 'inactive')}
                  disabled={selfEdit}
                />
                {selfEdit && <p className="mt-1 text-xs text-neutral-400">You cannot change your own status.</p>}
              </div>
            </div>
            <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100 pt-2">
              {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of server-provided ISO strings */}
              <div className={metaRow} suppressHydrationWarning>
                <span className="text-neutral-500">Last login</span>
                <span className="font-medium text-charcoal">{formatLastLogin(target.last_login_at)}</span>
              </div>
              {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of server-provided ISO strings */}
              <div className={metaRow} suppressHydrationWarning>
                <span className="text-neutral-500">Created</span>
                <span className="font-medium text-charcoal">{formatLastLogin(target.created_at)}</span>
              </div>
              <div className={metaRow}>
                <span className="text-neutral-500">Password</span>
                <span className="flex items-center gap-2">
                  {target.must_change_password && (
                    <StatusBadge tone="warning" size="sm">Change required</StatusBadge>
                  )}
                  <Button variant="command" size="sm" onClick={() => { setResetDone(false); resetPassword.reset(); setResetOpen(true); }}>
                    Reset Password
                  </Button>
                </span>
              </div>
            </div>
          </DetailCard>
        </div>

        {/* Right — security roles subgrid */}
        <DetailCard
          title="Security Roles"
          badge={
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-neutral-100 text-xs font-semibold text-neutral-600">
              {effective.roles.length}
            </span>
          }
          bodyClassName="p-0"
        >
          <div className="subgrid-panel">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="px-6 py-2.5 text-left label-th">Role Name</th>
                  <th className="w-12 px-4 py-2.5" aria-label="Remove" />
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {effective.roles.map((r) => {
                  const lockedOn = effective.roles.length === 1;
                  return (
                    <tr key={r}>
                      <td className="px-6 py-3 text-charcoal">{humanizeRole(r)}</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => removeRole(r)}
                          disabled={lockedOn}
                          aria-label={`Remove role ${humanizeRole(r)}`}
                          title={lockedOn ? 'At least one role is required' : undefined}
                          className="interactive rounded-md p-1 text-neutral-400 hover:text-[var(--color-danger)] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {addableRoles.length > 0 && (
            <div className="border-t border-neutral-100 px-4 py-3">
              <Select
                aria-label="Add role"
                options={addableRoles}
                value=""
                placeholder="+ Add role…"
                onChange={(e) => set('roles', [...effective.roles, e.target.value])}
              />
            </div>
          )}
        </DetailCard>
      </div>

      {update.isError && (
        <p className="text-xs text-[var(--color-danger)]">{update.error?.message}</p>
      )}

      {/* Footer actions — appear when the draft diverges */}
      {dirty && (
        <div className="animate-slide-up fixed inset-x-0 bottom-0 z-40 border-t border-[var(--color-warm-border)] bg-white/95 px-6 py-3 backdrop-blur supports-[backdrop-filter]:bg-white/85">
          <div className="mx-auto flex max-w-6xl items-center justify-end gap-2">
            <Button variant="command" size="sm" onClick={() => setDraft(null)} disabled={update.isPending}>
              Cancel
            </Button>
            <Button size="sm" loading={update.isPending} disabled={!canSave} onClick={save}>
              Save Changes
            </Button>
          </div>
        </div>
      )}

      <ResetPasswordDialog
        key={resetOpen ? `reset-${userId}` : 'reset-none'}
        target={resetOpen ? target : null}
        onClose={() => { setResetOpen(false); resetPassword.reset(); setResetDone(false); }}
        onSubmit={(password, requireChange) => resetPassword.mutate({ password, requireChange })}
        isPending={resetPassword.isPending}
        error={resetPassword.isError ? resetPassword.error?.message : null}
        done={resetDone}
      />
    </div>
  );
}
