'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import type { UserRow } from '../_lib/types';

interface SetPinDialogProps {
  target: UserRow | null;
  onClose: () => void;
  onSubmit: (pin: string) => void;
  isPending: boolean;
  error?: string | null;
  done: boolean;
}

const PIN_LENGTH = 4;
const onlyDigits = (v: string) => v.replace(/\D/g, '').slice(0, PIN_LENGTH);

/** Super-admin: set a 4-digit mobile check-in PIN for a user. */
export default function SetPinDialog({
  target,
  onClose,
  onSubmit,
  isPending,
  error,
  done,
}: SetPinDialogProps) {
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  // Fields start empty. The parent (UsersSection) renders this dialog with
  // `key={pinTarget?.id}`, so it fully remounts per target/open — giving fresh
  // state without an effect that syncs state from the `target` prop.

  const mismatch = confirm.length === PIN_LENGTH && pin !== confirm;
  const canSubmit = pin.length === PIN_LENGTH && pin === confirm && !isPending;

  return (
    <Dialog
      isOpen={target !== null}
      onClose={onClose}
      variant="modal"
      size="sm"
      ariaLabel="Set check-in PIN"
      header={<h3 className="text-sm font-semibold text-charcoal">Set Check-in PIN</h3>}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="command" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button size="sm" loading={isPending} disabled={!canSubmit} onClick={() => onSubmit(pin)}>
            Set PIN
          </Button>
        </div>
      }
    >
      <div className="space-y-4 px-6 py-4">
        {target && (
          <div className="rounded-lg bg-neutral-50 p-3">
            <p className="text-sm font-semibold text-charcoal">{target.full_name}</p>
            <p className="text-xs text-neutral-500">{target.email}</p>
          </div>
        )}

        {done ? (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
            Check-in PIN updated. Share it with the user securely.
          </p>
        ) : (
          <>
            <div>
              <label htmlFor="pin-new" className="label-th">New PIN</label>
              <input
                id="pin-new"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={pin}
                onChange={(e) => setPin(onlyDigits(e.target.value))}
                maxLength={PIN_LENGTH}
                placeholder="••••"
                className="mt-1 h-9 w-full rounded-lg border border-neutral-200 px-3 text-sm tracking-[0.5em] focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
              />
              <p className="mt-1 text-xs text-neutral-400">4 digits, used for mobile check-in.</p>
            </div>

            <div>
              <label htmlFor="pin-confirm" className="label-th">Confirm PIN</label>
              <input
                id="pin-confirm"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={confirm}
                onChange={(e) => setConfirm(onlyDigits(e.target.value))}
                maxLength={PIN_LENGTH}
                placeholder="••••"
                className="mt-1 h-9 w-full rounded-lg border border-neutral-200 px-3 text-sm tracking-[0.5em] focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
              />
              {mismatch && <p className="mt-1 text-xs text-red-600">PINs do not match.</p>}
            </div>

            {error && <p className="text-xs text-red-600">{error}</p>}
          </>
        )}
      </div>
    </Dialog>
  );
}
