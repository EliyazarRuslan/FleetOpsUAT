'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import type { UserRow } from '../_lib/types';

interface ResetPasswordDialogProps {
  target: UserRow | null;
  onClose: () => void;
  onSubmit: (password: string, requireChange: boolean) => void;
  isPending: boolean;
  error?: string | null;
  done: boolean;
}

/** Super-admin: manually set a user's password. */
export default function ResetPasswordDialog({
  target,
  onClose,
  onSubmit,
  isPending,
  error,
  done,
}: ResetPasswordDialogProps) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [requireChange, setRequireChange] = useState(false);
  // Fields start empty. The parent (UsersSection) renders this dialog with
  // `key={resetTarget?.id}`, so it fully remounts per target/open — giving
  // fresh state without an effect that syncs state from the `target` prop.

  const mismatch = confirm.length > 0 && password !== confirm;
  const canSubmit = password.length >= 8 && password === confirm && !isPending;

  return (
    <Dialog
      isOpen={target !== null}
      onClose={onClose}
      variant="modal"
      size="sm"
      ariaLabel="Reset password"
      header={<h3 className="text-sm font-semibold text-ink">Reset Password</h3>}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="command" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button size="sm" loading={isPending} disabled={!canSubmit} onClick={() => onSubmit(password, requireChange)}>
            Set Password
          </Button>
        </div>
      }
    >
      <div className="space-y-4 px-6 py-4">
        {target && (
          <div className="rounded-lg bg-neutral-50 p-3">
            <p className="text-sm font-semibold text-ink">{target.full_name}</p>
            <p className="text-xs text-neutral-500">{target.email}</p>
          </div>
        )}

        {done ? (
          <p className="rounded-lg bg-[var(--status-success-bg)] px-3 py-2 text-xs font-medium text-[var(--status-success-fg)]">
            Password updated. Share it with the user securely.
          </p>
        ) : (
          <>
            <div>
              <label htmlFor="rp-pw" className="label-th">New password</label>
              <div className="relative mt-1">
                <input
                  id="rp-pw"
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={8}
                  autoComplete="new-password"
                  className="h-9 w-full rounded-lg border border-neutral-200 px-3 pr-14 text-xs focus-visible:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/20"
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-neutral-500 hover:text-neutral-700"
                >
                  {show ? 'Hide' : 'Show'}
                </button>
              </div>
              <p className="mt-1 text-xs text-neutral-400">Minimum 8 characters.</p>
            </div>

            <div>
              <label htmlFor="rp-confirm" className="label-th">Confirm password</label>
              <input
                id="rp-confirm"
                type={show ? 'text' : 'password'}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                className="mt-1 h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/20"
              />
              {mismatch && <p className="mt-1 text-xs text-[var(--status-danger-fg)]">Passwords do not match.</p>}
            </div>

            <label className="flex items-center gap-2 text-xs text-neutral-600">
              <input
                type="checkbox"
                checked={requireChange}
                onChange={(e) => setRequireChange(e.target.checked)}
                className="size-4 rounded border-neutral-300"
              />
              Require change on next web login
            </label>

            {error && <p className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
          </>
        )}
      </div>
    </Dialog>
  );
}
