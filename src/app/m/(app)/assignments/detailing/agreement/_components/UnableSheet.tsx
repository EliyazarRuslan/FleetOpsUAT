'use client';

import { useId, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { cn } from '@/lib/utils';

export type UnableReason = 'customer_refused' | 'signatory_absent' | 'other';

export const UNABLE_REASONS: readonly { value: UnableReason; label: string }[] = [
  { value: 'customer_refused', label: 'Customer refused to sign' },
  { value: 'signatory_absent', label: 'Person who can sign is not here' },
  { value: 'other', label: 'Other' },
];
export const UNABLE_NOTE_MAX = 300;

interface UnableSheetProps {
  open: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (reason: UnableReason, note: string) => void;
}

/** "Can't get signature": a reason (and a note for Other), then Confirm. Mount while open. */
export default function UnableSheet({ open, busy = false, onCancel, onConfirm }: UnableSheetProps) {
  const base = useId();
  const [reason, setReason] = useState<UnableReason | null>(null);
  const [note, setNote] = useState('');
  const noteNeeded = reason === 'other';
  const ready = reason !== null && (!noteNeeded || note.trim().length > 0);

  return (
    <Dialog
      isOpen={open}
      // Held open while the request runs, so its outcome is seen.
      onClose={() => { if (!busy) onCancel(); }}
      blockBackdropClose={busy}
      variant="sheet-bottom"
      className="max-h-[92dvh]"
      ariaLabelledBy={`${base}-title`}
      footer={
        <div className="flex gap-3">
          <Button type="button" variant="command" size="lg" className="flex-1" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="button"
            size="lg"
            className="flex-[2]"
            disabled={!ready || busy}
            loading={busy}
            onClick={() => reason && onConfirm(reason, note.trim())}
          >
            Confirm
          </Button>
        </div>
      }
    >
      <div className="px-5 pb-2 pt-6">
        <h2 id={`${base}-title`} className="text-2xl font-semibold tracking-tight text-charcoal">Can&apos;t get signature</h2>
        <p className="mt-1 text-mobile-support text-neutral-600">The office sees the reason and follows up with the customer.</p>
      </div>
      <fieldset className="flex flex-col gap-2 px-5 py-3">
        <legend className="sr-only">Reason</legend>
        {UNABLE_REASONS.map(({ value, label }) => (
          <label
            key={value}
            className={cn(
              'interactive flex min-h-12 items-center gap-3 rounded-md border px-3 text-mobile-body',
              reason === value ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/5' : 'border-[var(--color-warm-border)]',
            )}
          >
            <input
              type="radio"
              name={`${base}-reason`}
              value={value}
              checked={reason === value}
              onChange={() => setReason(value)}
              disabled={busy}
              className="size-5 accent-[var(--color-primary)]"
            />
            {label}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-1 px-5 pb-5">
        <label htmlFor={`${base}-note`} className="text-mobile-label font-semibold text-neutral-600">
          Note {noteNeeded ? '' : <span className="font-normal text-neutral-500">(optional)</span>}
        </label>
        <textarea
          id={`${base}-note`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={UNABLE_NOTE_MAX}
          rows={3}
          disabled={busy}
          aria-required={noteNeeded}
          placeholder={noteNeeded ? 'What happened?' : ''}
          className="w-full rounded-md border border-[var(--color-warm-border)] bg-white px-3 py-2 text-mobile-body text-charcoal focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
        />
        {noteNeeded && !note.trim() && (
          <p className="text-mobile-label text-[var(--color-warning)]">Add a note for Other.</p>
        )}
      </div>
    </Dialog>
  );
}
