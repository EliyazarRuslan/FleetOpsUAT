'use client';

import { useState } from 'react';
import { useOnline } from '@/lib/mobile/useOnline';
import { cn } from '@/lib/utils';
import RecipientFields from './RecipientFields';
import { canSend, SKIP_REASONS, sentLine } from './customerCopyModel';
import { useCustomerCopy, type SentState } from './useCustomerCopy';

interface CustomerCopyStepProps {
  voucherId: number;
  voucherNo: string;
  initialSent?: SentState | null;
  className?: string;
}

const BTN = 'interactive flex min-h-12 w-full items-center justify-center gap-2 rounded-lg px-4 text-mobile-body font-semibold disabled:cursor-not-allowed disabled:opacity-50';

function ShareIcon() {
  return (
    <svg aria-hidden className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0-12l-4 4m4-4l4 4M5 13v6a2 2 0 002 2h10a2 2 0 002-2v-6" />
    </svg>
  );
}

/**
 * After the PDF is issued: email the customer their copy (prefilled from the
 * job's customer), or hand the PDF to another app with Share, or skip with a
 * reason. Sending needs a connection; Share works from the downloaded file.
 */
export default function CustomerCopyStep({ voucherId, voucherNo, initialSent = null, className }: CustomerCopyStepProps) {
  const online = useOnline();
  const copy = useCustomerCopy({ voucherId, voucherNo, initialSent });
  const [tried, setTried] = useState(false);
  const [skipOpen, setSkipOpen] = useState(false);
  const showForm = (!copy.sent || copy.editing) && !copy.skipped;
  const ready = canSend(copy.emails);

  return (
    <section aria-labelledby="customer-copy-title" className={cn('card flex w-full flex-col gap-4 p-5 text-left', className)}>
      <header>
        <p className="text-mobile-label font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">Customer copy</p>
        <h2 id="customer-copy-title" className="text-mobile-body font-semibold text-charcoal">Send the signed PDF to the customer</h2>
      </header>

      {copy.sent && !copy.editing && (
        <div role="status" className="flex items-start gap-3 rounded-lg bg-[var(--status-success-bg)] px-3 py-3 text-[var(--status-success-fg)]">
          <svg aria-hidden className="mt-0.5 size-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
          <div className="flex-1">
            <p className="text-mobile-support font-semibold">{sentLine(copy.sent.sentTo, copy.sent.sentAt)}</p>
            <button type="button" onClick={() => copy.setEditing(true)} className="interactive mt-1 text-mobile-label font-semibold underline underline-offset-2">
              Send again
            </button>
          </div>
        </div>
      )}

      {copy.skipped && (
        <p role="status" className="flex items-center justify-between gap-3 rounded-lg bg-[var(--color-muted-bg)] px-3 py-3 text-mobile-support text-neutral-600">
          <span>Not sent — {copy.skipped.toLowerCase()}.</span>
          <button type="button" onClick={() => copy.setSkipped(null)} className="interactive font-semibold text-charcoal underline underline-offset-2">
            Send anyway
          </button>
        </p>
      )}

      {showForm && (
        <>
          <RecipientFields
            rows={copy.rows}
            note={copy.note}
            disabled={copy.sending}
            showErrors={tried}
            onEmail={copy.setEmail}
            onAdd={copy.addEmail}
            onRemove={copy.removeEmail}
            onNote={copy.setNote}
          />
          {copy.error && (
            <p role="alert" className="rounded-lg bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support font-medium text-[var(--status-danger-fg)]">
              {copy.error}
            </p>
          )}
          <button
            type="button"
            disabled={!online || copy.sending}
            onClick={() => {
              setTried(true);
              if (ready) void copy.send();
            }}
            className={cn(BTN, 'bg-[var(--color-primary)] text-charcoal hover:bg-[var(--color-primary-dark)]')}
          >
            {!online ? 'Send when back online' : copy.sending ? 'Sending…' : 'Send email'}
          </button>
        </>
      )}

      <button type="button" onClick={() => void copy.share()} className={cn(BTN, 'border border-[var(--color-warm-border)] bg-white text-charcoal')}>
        <ShareIcon />
        Share PDF
      </button>
      {copy.shareNote && <p role="status" className="text-mobile-label text-neutral-600">{copy.shareNote}</p>}

      {showForm && !copy.sent && (
        <SkipChooser open={skipOpen} onOpen={() => setSkipOpen(true)} onPick={(r) => { copy.setSkipped(r); setSkipOpen(false); }} />
      )}
    </section>
  );
}

function SkipChooser({ open, onOpen, onPick }: { open: boolean; onOpen: () => void; onPick: (r: (typeof SKIP_REASONS)[number]) => void }) {
  if (!open) {
    return (
      <button type="button" onClick={onOpen} className="interactive self-center rounded-full px-3 py-2 text-mobile-support font-semibold text-neutral-600">
        Skip
      </button>
    );
  }
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-1 text-mobile-label font-semibold text-neutral-600">Why not send it?</legend>
      <div className="flex flex-wrap gap-2">
        {SKIP_REASONS.map((r) => (
          <button key={r} type="button" onClick={() => onPick(r)} className="interactive min-h-11 rounded-full border border-[var(--color-warm-border)] bg-white px-3 text-mobile-support font-semibold text-charcoal">
            {r}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
