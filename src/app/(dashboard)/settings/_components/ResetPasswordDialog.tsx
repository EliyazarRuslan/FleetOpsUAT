'use client';

import { useState } from 'react';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import SubmitHint from '@/components/ui/form/SubmitHint';
import type { UserRow } from '../_lib/types';

interface ResetPasswordDialogProps {
  target: UserRow | null;
  onClose: () => void;
  onSubmit: (password: string, requireChange: boolean) => void;
  isPending: boolean;
  error?: string | null;
  done: boolean;
}

interface PasswordDraft {
  password: string;
  confirm: string;
  show: boolean;
  requireChange: boolean;
}

const EMPTY: PasswordDraft = { password: '', confirm: '', show: false, requireChange: false };

function missingFor(d: PasswordDraft): string[] {
  const mismatch = d.confirm.length > 0 && d.password !== d.confirm;
  return [
    ...(d.password.length >= 8 ? [] : ['New password (8+ characters)']),
    ...(d.confirm.length > 0 && !mismatch ? [] : ['Matching confirmation']),
  ];
}

/** Super-admin: manually set a user's password. The parent remounts it per target (`key`). */
export default function ResetPasswordDialog({ target, onClose, onSubmit, isPending, error, done }: ResetPasswordDialogProps) {
  const [draft, setDraft] = useState(EMPTY);
  const missing = missingFor(draft);
  const footer = done ? (
    <ModalFooter primaryLabel="Done" onPrimary={onClose} showCancel={false} />
  ) : (
    <ModalFooter
      primaryLabel="Set password"
      onPrimary={() => onSubmit(draft.password, draft.requireChange)}
      loading={isPending}
      disabled={missing.length > 0 || isPending}
      primaryDescribedBy="reset-pw-hint"
      hint={<SubmitHint id="reset-pw-hint" missing={missing} />}
    />
  );

  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      size="sm"
      title={`Reset password · ${target?.full_name || target?.email || ''}`}
      description={target?.email}
      dirty={!done && (draft.password.length > 0 || draft.confirm.length > 0)}
      footer={footer}
    >
      {done ? (
        <p className="rounded-lg bg-[var(--status-success-bg)] px-3 py-2 text-xs font-medium text-[var(--status-success-fg)]">
          Password updated. Share it with the user securely.
        </p>
      ) : (
        <PasswordFields draft={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} error={error} />
      )}
    </Modal>
  );
}

function PasswordFields({
  draft,
  onChange,
  error,
}: {
  draft: PasswordDraft;
  onChange: (patch: Partial<PasswordDraft>) => void;
  error?: string | null;
}) {
  const type = draft.show ? 'text' : 'password';
  const mismatch = draft.confirm.length > 0 && draft.password !== draft.confirm;
  return (
    <div className="space-y-4">
      <Input
        id="rp-pw"
        label="New password"
        required
        type={type}
        value={draft.password}
        onChange={(e) => onChange({ password: e.target.value })}
        minLength={8}
        autoComplete="new-password"
        hint="Minimum 8 characters."
      />
      <Input
        id="rp-confirm"
        label="Confirm password"
        required
        type={type}
        value={draft.confirm}
        onChange={(e) => onChange({ confirm: e.target.value })}
        autoComplete="new-password"
        error={mismatch ? 'Passwords do not match.' : undefined}
      />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-neutral-600">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.show}
            onChange={(e) => onChange({ show: e.target.checked })}
            className="size-4 rounded border-neutral-300"
          />
          Show passwords
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.requireChange}
            onChange={(e) => onChange({ requireChange: e.target.checked })}
            className="size-4 rounded border-neutral-300"
          />
          Require change on next web login
        </label>
      </div>
      {error && <ErrorInlineAlert message={error} />}
    </div>
  );
}
