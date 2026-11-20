'use client';

import { useId, useState } from 'react';
import { useOnline } from '@/lib/mobile/useOnline';
import { cn } from '@/lib/utils';
import RecipientFields from './RecipientFields';
import { canSend, COPY_OFFLINE_MESSAGE, earlierSentLine, SKIP_REASONS, sentLine } from './customerCopyModel';
import { useCustomerCopy, type CustomerCopyState, type SentState } from './useCustomerCopy';

interface CustomerCopyStepProps {
  voucherId: number;
  voucherNo: string;
  initialSent?: SentState | null;
  /** The voucher's signatures — an email sent before the newest one shows as an earlier copy. */
  signatures?: readonly { signedAt: string }[];
  /** Why the copy can't go out yet (a newer signature still syncing) — replaces Email / WhatsApp. */
  hold?: string | null;
  className?: string;
}

const BTN = 'interactive flex min-h-12 flex-1 items-center justify-center gap-2 rounded-md px-4 text-mobile-body font-semibold disabled:cursor-not-allowed disabled:opacity-50';

function MailIcon() {
  return (
    <svg aria-hidden className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5v10.5H3.75zM3.75 7.5l8.25 6 8.25-6" />
    </svg>
  );
}

function ChatIcon() {
  return (
    <svg aria-hidden className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 19.5l1.2-3.6A7.5 7.5 0 1112 19.5a7.4 7.4 0 01-3.9-1.1z" />
    </svg>
  );
}

/**
 * After a PDF is issued (any signed stage, or the final voucher): email the
 * customer their copy (prefilled from the job's customer), or put the PDF on
 * the share sheet for WhatsApp, or skip with a reason. Both need a connection.
 */
export default function CustomerCopyStep({ voucherId, voucherNo, initialSent = null, signatures, hold = null, className }: CustomerCopyStepProps) {
  const online = useOnline();
  const copy = useCustomerCopy({ voucherId, voucherNo, initialSent, signatures });
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} className={cn('card flex w-full flex-col gap-4 p-5 text-left', className)}>
      <header>
        <p className="text-mobile-label font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">Customer copy</p>
        <h2 id={titleId} className="text-mobile-body font-semibold text-charcoal">Send the PDF to the customer</h2>
      </header>
      {hold ? (
        <p role="status" className="rounded-md bg-[var(--status-warning-bg)] px-3 py-3 text-mobile-support text-[var(--status-warning-fg)]">
          {hold}
        </p>
      ) : (
        <CopyBody copy={copy} online={online} />
      )}
    </section>
  );
}

function CopyBody({ copy, online }: { copy: CustomerCopyState; online: boolean }) {
  const [tried, setTried] = useState(false);
  const showForm = (!copy.sent || copy.editing) && !copy.skipped;
  const email = () => {
    setTried(true);
    if (canSend(copy.emails)) void copy.send();
  };

  return (
    <>
      {copy.sent && !copy.editing && <SentBanner copy={copy} />}
      <SkippedLine copy={copy} />
      {showForm && copy.earlier && <p className="text-mobile-label text-neutral-600">{earlierSentLine(copy.earlier)}</p>}
      {showForm && (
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
      )}
      {showForm && copy.error && (
        <p role="alert" className="rounded-md bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support font-medium text-[var(--status-danger-fg)]">
          {copy.error}
        </p>
      )}
      <CopyActions copy={copy} online={online} showEmail={showForm} onEmail={email} />
      {showForm && !copy.sent && <SkipChooser onPick={copy.setSkipped} />}
    </>
  );
}

/** Email (while the form shows) and WhatsApp, the offline reason, and what the share sheet did. */
function CopyActions({ copy, online, showEmail, onEmail }: { copy: CustomerCopyState; online: boolean; showEmail: boolean; onEmail: () => void }) {
  return (
    <>
      {!online && <p role="status" className="text-mobile-support font-medium text-[var(--color-warning)]">{COPY_OFFLINE_MESSAGE}</p>}
      <div className="flex gap-2">
        {showEmail && (
          <button type="button" disabled={!online || copy.sending} onClick={onEmail} className={cn(BTN, 'bg-[var(--color-primary)] text-charcoal hover:bg-[var(--color-primary-dark)]')}>
            <MailIcon />
            {copy.sending ? 'Sending…' : 'Email'}
          </button>
        )}
        <button type="button" disabled={!online || copy.sharing} onClick={() => void copy.share()} className={cn(BTN, 'border border-[var(--color-warm-border)] bg-white text-charcoal')}>
          <ChatIcon />
          WhatsApp
        </button>
      </div>
      {copy.shared && <p role="status" className="text-mobile-label font-semibold text-[var(--status-success-fg)]">{copy.shared}</p>}
      {copy.shareNote && <p role="status" className="text-mobile-label text-neutral-600">{copy.shareNote}</p>}
    </>
  );
}

function SkippedLine({ copy }: { copy: CustomerCopyState }) {
  if (!copy.skipped) return null;
  return (
    <p role="status" className="flex items-center justify-between gap-3 rounded-md bg-[var(--color-muted-bg)] px-3 py-3 text-mobile-support text-neutral-600">
      <span>Not sent — {copy.skipped.toLowerCase()}.</span>
      <button type="button" onClick={() => copy.setSkipped(null)} className="interactive font-semibold text-charcoal underline underline-offset-2">
        Send anyway
      </button>
    </p>
  );
}

function SentBanner({ copy }: { copy: CustomerCopyState }) {
  if (!copy.sent) return null;
  return (
    <div role="status" className="flex items-start gap-3 rounded-md bg-[var(--status-success-bg)] px-3 py-3 text-[var(--status-success-fg)]">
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
  );
}

function SkipChooser({ onPick }: { onPick: (r: (typeof SKIP_REASONS)[number]) => void }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="interactive self-center rounded-md px-3 py-2 text-mobile-support font-semibold text-neutral-600">
        Skip
      </button>
    );
  }
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-1 text-mobile-label font-semibold text-neutral-600">Why not send it?</legend>
      <div className="flex flex-wrap gap-2">
        {SKIP_REASONS.map((r) => (
          <button key={r} type="button" onClick={() => onPick(r)} className="interactive min-h-11 rounded-md border border-[var(--color-warm-border)] bg-white px-3 text-mobile-support font-semibold text-charcoal">
            {r}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
