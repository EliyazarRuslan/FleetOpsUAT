'use client';

import { useEffect, useState } from 'react';
import Image from '@/components/security/CspImage';
import { useRouter } from 'next/navigation';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { MobileApiError } from '@/lib/mobile/client';
import { mobileSsoStartUrl } from '@/lib/mobile/ssoStart';

import { TENANT, staffEmailPlaceholder } from '@/lib/tenant';
const SSO_ERRORS: Record<string, string> = {
  sso_denied: 'Microsoft sign-in was cancelled.',
  sso_error: 'Microsoft sign-in failed. Try again.',
  sso_no_email: 'No email found on your Microsoft account.',
  sso_account_inactive: 'Your account is disabled. Contact your admin.',
  sso_not_configured: 'Microsoft sign-in is not configured.',
};

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function MobileLoginPage() {
  const { login, isAuthenticated, loading: authLoading } = useMobileAuth();
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [ssoSubmitting, setSsoSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Bounce already-authenticated sessions straight into the app.
  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- mobile auth is client-side (JWT in localStorage); the server cannot know auth state, so a server redirect() is impossible here
    if (!authLoading && isAuthenticated) router.replace('/m/assignments');
  }, [authLoading, isAuthenticated, router]);

  // Surface an SSO failure passed back as ?error= (read from the URL after
  // mount to avoid a Suspense/useSearchParams hydration boundary).
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('error');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot read of ?error= after mount; pre-existing pattern, flagged after react-hooks plugin bump
    if (code) setError(SSO_ERRORS[code] ?? 'Sign-in failed. Try again.');
  }, []);

  const canSubmit = email.trim().length > 0 && password.length > 0 && !submitting;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setError('');
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      router.replace('/m/assignments');
    } catch (err) {
      setError(
        err instanceof MobileApiError ? err.message : 'Sign in failed. Try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleSso() {
    setError('');
    setSsoSubmitting(true);
    // Cookie-free mobile SSO: App Proxy Host rewrite / missing Secure cookies
    // break the web SSO → /m/sso/bridge → from-web chain. Mint the mobile JWT
    // in the OAuth callback and hand it back via /m/sso/complete fragment.
    window.location.assign(mobileSsoStartUrl());
  }

  return (
    <div className="flex flex-1 flex-col justify-center px-6 py-12">
      <header className="mb-8 flex flex-col items-center text-center">
        <Image
          src={TENANT.logo.svg}
          alt={`${TENANT.name} logo`}
          width={72}
          height={72}
          priority
          unoptimized
          className="mb-4 size-18"
        />
        <p className="text-mobile-label font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
          {TENANT.name}
        </p>
        <h1 className="crm-page-title mt-1">FleetOps Mobile</h1>
        <p className="mt-1 text-mobile-support text-neutral-600">Sign in to your field account</p>
      </header>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Input
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          inputSize="lg"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={staffEmailPlaceholder()}
          required
        />

        <div className="relative">
          <Input
            label="Password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            inputSize="lg"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            required
          />
          <button
            type="button"
            onClick={() => setShowPassword((s) => !s)}
            aria-pressed={showPassword}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="interactive absolute right-0 top-[26px] flex min-h-11 items-center rounded-sm px-3 text-mobile-label font-semibold text-neutral-600 hover:text-charcoal"
          >
            {showPassword ? 'Hide' : 'Show'}
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]"
          >
            {error}
          </p>
        )}

        <Button type="submit" size="lg" loading={submitting} disabled={!canSubmit} className="w-full">
          Sign in
        </Button>
      </form>

      <div className="my-6 flex items-center gap-3 text-mobile-label uppercase tracking-label text-neutral-500">
        <span aria-hidden className="h-px flex-1 bg-[var(--color-warm-border)]" />
        or
        <span aria-hidden className="h-px flex-1 bg-[var(--color-warm-border)]" />
      </div>

      <Button
        variant="command"
        size="lg"
        loading={ssoSubmitting}
        onClick={handleSso}
        className="w-full"
        icon={
          <svg className="size-4" viewBox="0 0 23 23" aria-hidden>
            <path fill="#f25022" d="M1 1h10v10H1z" />
            <path fill="#7fba00" d="M12 1h10v10H12z" />
            <path fill="#00a4ef" d="M1 12h10v10H1z" />
            <path fill="#ffb900" d="M12 12h10v10H12z" />
          </svg>
        }
      >
        Sign in with Microsoft
      </Button>
    </div>
  );
}
