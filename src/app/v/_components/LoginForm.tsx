'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { vendorApi, type VendorApiError } from '@/lib/vendorPortal/client';
import { authErrorMessage } from '../_lib/authMessages';
import { useVendorSession, vendorSessionKey } from '../_lib/useVendorSession';
import { FormCard } from './AuthShell';
import { FormAlert, PasswordField, SubmitButton, TextField } from './FormControls';

interface LoginResult {
  displayName: string;
  mustChangePassword: boolean;
}

interface Credentials {
  username: string;
  password: string;
}

export default function LoginForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useVendorSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Already signed in (e.g. a bookmarked /v/login) → straight to the jobs.
  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- the vendor session is resolved client-side from /api/vendor/auth/me (it re-checks credential_version in the DB); pages stay static and never query the DB during render
    if (session.status === 'ready') router.replace('/v');
    // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- same: client-resolved vendor session
    else if (session.status === 'must-change') router.replace('/v/password');
  }, [session.status, router]);

  const login = useMutation<LoginResult, VendorApiError, Credentials>({
    mutationFn: (body) => vendorApi.send<LoginResult>('POST', '/api/vendor/auth/login', body),
    // A failed sign-in is a form error, never a global "go to login" redirect.
    meta: { authRedirect: false },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: vendorSessionKey });
      router.replace(result.mustChangePassword ? '/v/password' : '/v');
    },
  });

  const canSubmit = username.trim().length > 0 && password.length > 0;

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canSubmit || login.isPending) return;
    login.mutate({ username: username.trim(), password });
  }

  return (
    <FormCard
      title="Sign in to your workshop account"
      intro="Use the email and password Goldbell's workshop desk gave you."
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        <TextField
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="you@workshop.com.sg"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <FormAlert message={login.isError ? authErrorMessage(login.error) : null} />
        <SubmitButton pending={login.isPending} disabled={!canSubmit} pendingLabel="Signing in…">
          Sign in
        </SubmitButton>
      </form>
      <p className="mt-6 border-t border-dashed border-warm-border pt-4 text-mobile-label text-neutral-500">
        Locked out or forgot your password? Call the Goldbell workshop desk — they can reset it for you.
      </p>
    </FormCard>
  );
}
