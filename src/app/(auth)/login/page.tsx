'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Field from '@/components/ui/Field';
import PasswordVisibilityToggle from '../_components/PasswordVisibilityToggle';

import { TENANT, brandLine, staffEmailPlaceholder } from '@/lib/tenant';
const SSO_ERROR_MESSAGES: Record<string, string> = {
  sso_denied: 'Sign-in was cancelled.',
  sso_error: 'SSO sign-in failed. Please try again.',
  sso_no_email: 'No email returned from Microsoft. Contact your administrator.',
  sso_account_inactive: 'Your account is inactive. Contact your administrator.',
};

// react-doctor-disable-next-line react-doctor/prefer-useReducer -- login form state slices are independent (credentials, toggles, async); reducer adds boilerplate without cohesion benefit
export default function LoginPage() {
  // TODO: refactor to useReducer (6 useState — login form + auth/UI state)
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [ssoLoading, setSsoLoading] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const errParam = new URLSearchParams(window.location.search).get('error');
    if (errParam && SSO_ERROR_MESSAGES[errParam]) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- pre-existing pattern; flagged after react-hooks plugin bump
      setError(SSO_ERROR_MESSAGES[errParam]);
    }
  }, []);

  function handleSso() {
    setSsoLoading(true);
    window.location.href = '/api/auth/sso';
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || 'Login failed');
        return;
      }

      const data = await res.json();

      if (!data.success) {
        setError(data.error || 'Login failed');
        return;
      }

      if (data.data.must_change_password) {
        router.push('/change-password');
        return;
      }

      router.push('/');
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full animate-fade-in">
      <div className="mb-8 lg:mb-10">
        <div className="font-display mb-6 flex size-10 items-center justify-center rounded-sm bg-[var(--color-primary)] text-sm font-black text-black lg:hidden">
          GB
        </div>
        <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary-dark)]">{brandLine(TENANT.productName)}</p>
        <h1 className="font-display mt-2 text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--color-neutral-700)]">Sign in</h1>
        <div className="mt-3 h-[2px] w-12 bg-[var(--color-primary)]" />
        <p className="mt-4 text-sm text-neutral-500">Use your {TENANT.name} credentials to continue.</p>
      </div>

      {error && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {error}
        </div>
      )}

      <Button
        variant="outline"
        size="lg"
        onClick={handleSso}
        disabled={ssoLoading || loading}
        icon={
          <svg className="size-4" viewBox="0 0 21 21" aria-hidden="true">
            <rect x="1" y="1" width="9" height="9" fill="#f25022" />
            <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
            <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
            <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
          </svg>
        }
        className="mb-4 w-full justify-center"
      >
        {ssoLoading ? 'Redirecting…' : 'Sign in with Microsoft'}
      </Button>

      <div className="mb-4 flex items-center gap-3 text-xs uppercase tracking-wider text-neutral-400">
        <span className="h-px flex-1 bg-neutral-200" />
        <span>or</span>
        <span className="h-px flex-1 bg-neutral-200" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="Email" htmlFor="login-email" required>
          <Input
            id="login-email"
            name="email"
            type="email"
            autoComplete="username"
            required
            maxLength={255}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={staffEmailPlaceholder()}
          />
        </Field>

        <Field label="Password" htmlFor="login-password" required>
          <div className="relative">
            <Input
              id="login-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
            />
            <PasswordVisibilityToggle visible={showPassword} onToggle={() => setShowPassword((v) => !v)} />
          </div>
        </Field>

        <Button
          type="submit"
          variant="accent"
          size="lg"
          loading={loading}
          className="w-full justify-center"
        >
          Sign In
        </Button>
      </form>
    </div>
  );
}
