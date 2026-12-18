'use client';

import { STUCK_PENDING_MS } from '@/lib/agreementSigning/stampTiming';
import { useEffect, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { FOCUS_RING } from '@/components/ui/controlStates';
import SigningBadge from './SigningBadge';
import type { SigningSummary } from './types';

export interface SigningActionsProps {
  signing: SigningSummary;
  /** From the attachment tiles: no open handover visit / job failed. */
  noOpenVisit?: boolean;
  jobFailed?: boolean;
  canUpload: boolean;
  canVoid: boolean;
  busy?: boolean;
  onPlace: () => void;
  onReplace: (file: File) => void;
  /** Call `done` once the void succeeded: the dialog stays open (with the typed reason) until then. */
  onVoid: (reason: string, done: () => void) => void;
  onRetry: () => void;
}

/** Remount when the server reports a new update so an old timer cannot offer an early retry. */
function StampRetry({ signing, busy, onRetry }: Pick<SigningActionsProps, 'signing' | 'busy' | 'onRetry'>) {
  const due = Date.parse(signing.updatedAt) + STUCK_PENDING_MS;
  const [ready, setReady] = useState(() => signing.stampStatus === 'failed' || Date.now() >= due);
  useEffect(() => {
    if (ready || !Number.isFinite(due)) return;
    const timer = setTimeout(() => setReady(true), Math.max(0, due - Date.now()));
    return () => clearTimeout(timer);
  }, [ready, due]);
  return ready ? <Button size="sm" variant="warning" onClick={onRetry} disabled={busy}>Retry</Button> : null;
}

/** The job's rental agreement: its state and what staff may do next. */
export default function SigningActions({
  signing, noOpenVisit, jobFailed, canUpload, canVoid, busy = false, onPlace, onReplace, onVoid, onRetry,
}: SigningActionsProps) {
  const [voidOpen, setVoidOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { status } = signing;
  const unfinished = status === 'signed' && (signing.stampStatus === 'failed' || signing.stampStatus === 'pending');

  return (
    <section aria-label="Rental agreement signature" className="flex flex-col gap-2 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-ink">Rental agreement</span>
        <SigningBadge state={{ ...signing, noOpenVisit, jobFailed }} />
        {status === 'signed' && signing.signerId && (
          <span className="text-xs text-neutral-600">{signing.signerDesignation ? `${signing.signerDesignation} · ` : ''}{signing.signerId}</span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {status === 'placing' && canUpload && (
          <Button size="sm" variant="primary" onClick={onPlace} disabled={busy}>Place signature box</Button>
        )}
        {status === 'awaiting' && canUpload && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) onReplace(file);
              }}
            />
            <Button size="sm" variant="command" onClick={() => fileRef.current?.click()} disabled={busy}>Replace PDF</Button>
          </>
        )}
        {unfinished && canUpload && (
          <StampRetry key={`${signing.stampStatus}:${signing.updatedAt}`} signing={signing} busy={busy} onRetry={onRetry} />
        )}
        {(status === 'signed' || status === 'unable') && canVoid && (
          <Button size="sm" variant="danger" onClick={() => setVoidOpen(true)} disabled={busy}>Void</Button>
        )}
        {signing.signedUrl && (
          <a href={signing.signedUrl} target="_blank" rel="noreferrer" className={`dashboard-touch inline-flex items-center text-sm font-medium text-[var(--color-primary-accessible)] underline-offset-2 hover:underline ${FOCUS_RING}`}>Download signed</a>
        )}
        <a href={signing.originalUrl} target="_blank" rel="noreferrer" className={`dashboard-touch inline-flex items-center text-sm font-medium text-[var(--color-primary-accessible)] underline-offset-2 hover:underline ${FOCUS_RING}`}>Download original</a>
      </div>
      {status === 'unable' && signing.unableNote && (
        <p className="text-xs text-neutral-600">{signing.unableNote}</p>
      )}
      <ConfirmDialog
        open={voidOpen}
        onClose={() => { if (!busy) setVoidOpen(false); }}
        onConfirm={({ reason }) => onVoid(reason, () => setVoidOpen(false))}
        title="Void this agreement?"
        description={status === 'unable'
          ? 'The unsigned record stays in the audit trail. Upload a new PDF afterwards to collect a signature.'
          : 'The signed copy stays in the audit trail. Upload a new PDF afterwards to collect a fresh signature.'}
        confirmLabel="Void"
        variant="danger"
        loading={busy}
        reason={{ label: 'Reason', minLength: 3, maxLength: 300 }}
      />
    </section>
  );
}
