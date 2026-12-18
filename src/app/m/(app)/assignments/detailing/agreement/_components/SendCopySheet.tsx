'use client';

import { useId, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { emailErrors, MAX_RECIPIENTS, recipients } from '@/app/m/(app)/voucher-forms/_components/customerCopy/customerCopyModel';

interface SendCopySheetProps {
  open: boolean;
  /** The customer's addresses on file (first ones used). */
  initialEmails: readonly string[];
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onSend: (to: string[]) => void;
}

/** Email the signed agreement: prefilled addresses, up to three, then Send copy. Mount while open. */
export default function SendCopySheet({ open, initialEmails, busy = false, error, onCancel, onSend }: SendCopySheetProps) {
  const base = useId();
  const [rows, setRows] = useState<string[]>(() => {
    // The addresses on file may repeat (any case) — start from each once.
    const start = recipients(initialEmails);
    return start.length > 0 ? start : [''];
  });
  const [tried, setTried] = useState(false);
  const errors = emailErrors(rows);
  const to = [...new Set(rows.map((r) => r.trim().toLowerCase()).filter(Boolean))];
  const ok = errors.every((e) => !e) && to.length > 0;

  const send = () => {
    setTried(true);
    if (ok) onSend(to);
  };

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
          <Button type="button" size="lg" className="flex-[2]" disabled={busy} loading={busy} onClick={send}>
            Send copy
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-6">
        <h2 id={`${base}-title`} className="text-2xl font-semibold tracking-tight text-charcoal">Email the signed copy</h2>
        {rows.map((value, i) => {
          const id = `${base}-email-${i}`;
          const err = tried ? errors[i] : '';
          return (
            <div key={id} className="flex flex-col gap-1">
              <label htmlFor={id} className="text-mobile-label font-semibold text-neutral-600">
                {i === 0 ? 'Customer email' : `Also send to (${i + 1})`}
              </label>
              <input
                id={id}
                type="email"
                inputMode="email"
                autoCapitalize="none"
                spellCheck={false}
                value={value}
                disabled={busy}
                aria-invalid={err ? true : undefined}
                onChange={(e) => setRows(rows.map((r, j) => (j === i ? e.target.value : r)))}
                placeholder="name@company.com"
                className={cn(
                  'h-12 w-full rounded-md border bg-white px-3 text-mobile-body text-charcoal focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]',
                  err ? 'border-[var(--color-danger)]' : 'border-[var(--color-warm-border)]',
                )}
              />
              {err && <p className="text-mobile-label font-medium text-[var(--status-danger-fg)]">{err}</p>}
            </div>
          );
        })}
        {rows.length < MAX_RECIPIENTS && (
          <button
            type="button"
            onClick={() => setRows([...rows, ''])}
            disabled={busy}
            className="interactive self-start rounded-md px-1 py-2 text-mobile-support font-semibold text-[var(--color-primary-accessible)]"
          >
            + Add another
          </button>
        )}
        {error && <p role="alert" className="text-mobile-support font-medium text-[var(--status-danger-fg)]">{error}</p>}
      </div>
    </Dialog>
  );
}
