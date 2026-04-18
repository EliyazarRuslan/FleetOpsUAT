'use client';

import { useState, useId, FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const emailId = useId();
  const passwordId = useId();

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

      const data = await res.json();

      if (!res.ok || !data.success) {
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
        <div className="mb-6 flex h-10 w-10 items-center justify-center rounded-xl bg-charcoal lg:hidden">
          <svg className="h-5 w-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6" />
          </svg>
        </div>
        <p className="label-eyebrow">FleetOps</p>
        <h1 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-charcoal">Sign in</h1>
        <p className="mt-2 text-sm text-neutral-500">Use your Goldbell credentials to continue.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            {error}
          </div>
        )}

        <div>
          <label htmlFor={emailId} className="mb-1 block text-sm font-medium text-neutral-600">
            Email
          </label>
          <input
            id={emailId}
            name="email"
            type="email"
            autoComplete="username"
            required
            maxLength={255}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-sm text-charcoal outline-none transition-colors placeholder:text-neutral-300 focus-visible:border-charcoal focus-visible:ring-2 focus-visible:ring-charcoal"
            placeholder="you@goldbell.com"
          />
        </div>

        <div>
          <label htmlFor={passwordId} className="mb-1 block text-sm font-medium text-neutral-600">
            Password
          </label>
          <input
            id={passwordId}
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-sm text-charcoal outline-none transition-colors placeholder:text-neutral-300 focus-visible:border-charcoal focus-visible:ring-2 focus-visible:ring-charcoal"
            placeholder="Enter your password"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="flex w-full min-h-[44px] items-center justify-center rounded-xl bg-charcoal px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-charcoal/90 disabled:opacity-50"
        >
          {loading ? (
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
          ) : (
            'Sign In'
          )}
        </button>
      </form>
    </div>
  );
}
