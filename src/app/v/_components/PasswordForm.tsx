'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { vendorApi } from '@/lib/vendorPortal/client';
import { useVendorMutation } from '@/lib/vendorPortal/useVendorMutation';
import { authErrorMessage } from '../_lib/authMessages';
import { allRulesMet, passwordRules } from '../_lib/passwordRules';
import { useVendorSession, vendorSessionKey } from '../_lib/useVendorSession';
import { FormCard } from './AuthShell';
import { FormAlert, PasswordField, SubmitButton } from './FormControls';
import OfflineNotice from './OfflineNotice';
import PasswordChecklist from './PasswordChecklist';

interface PasswordChange {
  current: string;
  next: string;
}

export default function PasswordForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useVendorSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');

  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- the vendor session is resolved client-side from /api/vendor/auth/me; pages stay static and never query the DB during render
    if (session.status === 'anonymous') router.replace('/v/login');
  }, [session.status, router]);

  const change = useVendorMutation<unknown, PasswordChange>({
    mutationFn: (body, { idempotencyKey }) =>
      vendorApi.send('POST', '/api/vendor/auth/password', body, { idempotencyKey }),
    onSuccess: async () => {
      toast.success('Password changed — you are all set.');
      await queryClient.invalidateQueries({ queryKey: vendorSessionKey });
      router.replace('/v');
    },
  });

  const rules = passwordRules({ current, next, confirm, username: session.me?.username ?? '' });
  const ready = current.length > 0 && allRulesMet(rules) && session.me !== null;
  const forced = session.status === 'must-change';

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready || change.isPending) return;
    change.mutate({ current, next });
  }

  return (
    <FormCard
      title={forced ? 'Choose your own password' : 'Change your password'}
      intro={
        forced
          ? 'The password you were given was temporary. Set a new one to open your jobs.'
          : 'Changing it signs you out on every other device.'
      }
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        <PasswordField
          label={forced ? 'Temporary password' : 'Current password'}
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          required
        />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          required
        />
        <PasswordField
          label="Confirm new password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          aria-invalid={confirm.length > 0 && confirm !== next}
          required
        />
        <PasswordChecklist rules={rules} />
        <OfflineNotice offline={change.offline} pending={change.isPending} onRetry={change.retryLast} />
        <FormAlert
          message={change.isError && !change.offline ? authErrorMessage(change.error) : null}
          items={change.error?.problems}
        />
        <SubmitButton pending={change.isPending} disabled={!ready} pendingLabel="Saving…">
          Save new password
        </SubmitButton>
      </form>
    </FormCard>
  );
}
