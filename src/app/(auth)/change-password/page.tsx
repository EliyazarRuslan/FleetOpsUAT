'use client';

import { useState, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { clearAssistantStorage } from '@/components/assistant/assistantTabs';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Field from '@/components/ui/Field';
import PasswordVisibilityToggle from '../_components/PasswordVisibilityToggle';

// react-doctor-disable-next-line react-doctor/prefer-useReducer -- password form has unrelated state shapes (3 password fields, 2 toggles, error, loading); each has distinct UI semantics
export default function ChangePasswordPage() {
  const router = useRouter();
  // TODO: refactor to useReducer (7 useState — password form fields + UI/show toggles)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirm) {
      setError('New passwords do not match');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!res.ok) {
        const data = await res.json();
        setError(data.error || 'Failed to change password');
        return;
      }
      const data = await res.json();
      if (!data.success) {
        setError(data.error || 'Failed to change password');
        return;
      }
      router.push('/');
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      console.error('[change-password] logout request failed:', err);
    }
    clearAssistantStorage();
    router.push('/login');
  }

  return (
    <div className="w-full animate-fade-in">
      <div className="mb-8 lg:mb-10">
        <div className="mb-6 flex size-10 items-center justify-center rounded-xl bg-charcoal lg:hidden">
          <svg className="size-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m0 0l-2-2m2 2l2-2M9 10V7a3 3 0 116 0v3m-9 0h12a2 2 0 012 2v7a2 2 0 01-2 2H6a2 2 0 01-2-2v-7a2 2 0 012-2z" />
          </svg>
        </div>
        <p className="label-eyebrow">Security</p>
        <h1 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-charcoal">Change password</h1>
        <p className="mt-2 text-sm text-neutral-500">Set a new password to continue.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            {error}
          </div>
        )}

        <Field label="Current password" htmlFor="cp-current" required>
          <div className="relative">
            <Input
              id="cp-current"
              type={showCurrentPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              maxLength={128}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
            <PasswordVisibilityToggle visible={showCurrentPassword} onToggle={() => setShowCurrentPassword((v) => !v)} />
          </div>
        </Field>

        <Field label="New password" htmlFor="cp-new" required>
          <div className="relative">
            <Input
              id="cp-new"
              type={showNewPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
            <PasswordVisibilityToggle visible={showNewPassword} onToggle={() => setShowNewPassword((v) => !v)} />
          </div>
        </Field>

        <Field label="Confirm new password" htmlFor="cp-confirm" required>
          <Input
            id="cp-confirm"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={128}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </Field>

        <Button
          type="submit"
          loading={loading}
          className="w-full justify-center"
        >
          Change password
        </Button>

        <Button
          variant="link"
          onClick={handleLogout}
          className="mx-auto block text-sm text-neutral-600 hover:text-charcoal underline"
        >
          Sign out instead
        </Button>
      </form>
    </div>
  );
}
