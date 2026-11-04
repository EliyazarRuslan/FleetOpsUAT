'use client';

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component behind auth; no SEO surface

import { useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import type { MeResponse } from '../../_lib/types';
import { useSettingsUsers } from '../../_lib/useSettingsUsers';
import ResetPasswordDialog from '../../_components/ResetPasswordDialog';
import { draftOf, type Draft, type SetDraftField } from './_components/draft';
import { useUserMutations } from './_components/useUserMutations';
import UserDetailHeader from './_components/UserDetailHeader';
import UserInfoCard from './_components/UserInfoCard';
import AccountInfoCard from './_components/AccountInfoCard';
import SecurityRolesCard from './_components/SecurityRolesCard';
import SaveBar from './_components/SaveBar';

function LoadingSkeleton() {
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

function canSaveDraft(d: Draft): boolean {
  return d.firstName.trim().length > 0 && d.email.trim().length > 0 && d.roles.length > 0;
}

export default function UserDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const userId = Number(params.id);

  const { data, isLoading } = useSettingsUsers();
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

  const { update, resetPassword, unlock } = useUserMutations(userId, {
    onSaved: () => setDraft(null),
    onReset: () => setResetDone(true),
  });

  if (isLoading && !data) return <LoadingSkeleton />;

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

  const set: SetDraftField = (key, value) => setDraft({ ...effective, [key]: value });
  const dirty = JSON.stringify(effective) !== JSON.stringify(draftOf(target));

  const save = () =>
    update.mutate({
      firstName: effective.firstName.trim(),
      lastName: effective.lastName.trim(),
      email: effective.email.trim(),
      phone: effective.phone.trim(),
      roles: effective.roles,
      status: effective.status,
    });

  const openReset = () => { setResetDone(false); resetPassword.reset(); setResetOpen(true); };
  const closeReset = () => { setResetOpen(false); resetPassword.reset(); setResetDone(false); };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <UserDetailHeader target={target} />

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <UserInfoCard draft={effective} set={set} />
          <AccountInfoCard
            target={target}
            draft={effective}
            set={set}
            selfEdit={selfEdit}
            onResetPassword={openReset}
            onUnlock={() => unlock.mutate()}
            unlockPending={unlock.isPending}
          />
        </div>
        <SecurityRolesCard roles={effective.roles} onChange={(roles) => set('roles', roles)} />
      </div>

      {update.isError && (
        <p className="text-xs text-[var(--status-danger-fg)]">{update.error?.message}</p>
      )}

      {unlock.isError && (
        <p className="text-xs text-[var(--status-danger-fg)]">{unlock.error?.message}</p>
      )}

      {dirty && (
        <SaveBar
          canSave={canSaveDraft(effective) && !update.isPending}
          isPending={update.isPending}
          onCancel={() => setDraft(null)}
          onSave={save}
        />
      )}

      <ResetPasswordDialog
        key={resetOpen ? `reset-${userId}` : 'reset-none'}
        target={resetOpen ? target : null}
        onClose={closeReset}
        onSubmit={(password, requireChange) => resetPassword.mutate({ password, requireChange })}
        isPending={resetPassword.isPending}
        error={resetPassword.isError ? resetPassword.error?.message : null}
        done={resetDone}
      />
    </div>
  );
}
