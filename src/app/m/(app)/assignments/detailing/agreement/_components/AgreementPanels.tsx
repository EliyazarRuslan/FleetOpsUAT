'use client';

import { useState } from 'react';
import MobileButton from '@/components/mobile/kit/MobileButton';
import Spinner from '@/components/ui/spinner';
import { getMobileToken, isOfflineError, MobileApiError } from '@/lib/mobile/client';
import { openPdfFrom } from '@/app/m/(app)/voucher-forms/_components/openPdf';
import { QUEUED_MESSAGE, type AgreementSigningView } from '../../_lib/agreementTypes';
import AgreementPages from './AgreementPages';

export const OFFLINE_ERROR = "No signal — try again when you're back online.";

/** The line to show for a failure: plain words for no signal, the server's / our own words otherwise. */
export function errorText(err: unknown, fallback: string): string {
  // A TypeError from fetch is the browser's "Failed to fetch" / "Load failed".
  if (isOfflineError(err) || err instanceof TypeError) return OFFLINE_ERROR;
  return err instanceof Error && err.message ? err.message : fallback;
}

export function placementOf(view: AgreementSigningView) {
  return view.box && view.pageWidth && view.pageHeight
    ? { box: view.box, pageWidth: view.pageWidth, pageHeight: view.pageHeight }
    : null;
}

async function loadSignedPdf(url: string): Promise<Blob> {
  const token = getMobileToken();
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : undefined, cache: 'no-store' });
  if (!res.ok) throw new MobileApiError('Could not open the signed agreement.', res.status);
  return res.blob();
}

/** The signature just drawn, for the agreement it was drawn on. */
export interface DrawnSignature { signingId: string; url: string }

export function SignedBanner({ queued, signerName }: { queued: boolean; signerName?: string | null }) {
  return (
    <p role="status" className="rounded-md bg-[var(--status-success-bg)] px-3 py-2 text-mobile-support font-semibold text-[var(--status-success-fg)]">
      {queued ? QUEUED_MESSAGE : `Signed${signerName ? ` by ${signerName}` : ''}`}
    </p>
  );
}

/**
 * After a sign: the status line; while the stamped PDF is not back yet, the
 * signed page with the signature just drawn laid in its box; then the PDF and
 * Send copy. A queued sign the server has since confirmed is shown as signed.
 */
export function SignedPanel({ view, drawn, queued, online, onSend, onUnable }: {
  view: AgreementSigningView; drawn: DrawnSignature | null; queued: boolean; online: boolean; onSend: () => void;
  /** A sign still on the phone can be given up for "Can't get signature" (D6). */
  onUnable?: () => void;
}) {
  const [openError, setOpenError] = useState<string | null>(null);
  const ready = !queued && view.stampStatus === 'done' && Boolean(view.signedUrl);
  const page = view.signPage ?? view.pageCount;
  const placement = placementOf(view);
  const overlay = drawn && drawn.signingId === view.signingId ? drawn.url : null;
  const open = () => {
    setOpenError(null);
    if (!view.signedUrl) return;
    const url = view.signedUrl;
    openPdfFrom(() => loadSignedPdf(url)).catch((err: unknown) => {
      console.error('[agreement-signing] could not open the signed copy', err);
      setOpenError(errorText(err, 'Could not open the signed agreement.'));
    });
  };
  return (
    <section className="flex flex-col gap-4">
      <SignedBanner queued={queued} signerName={view.signerName} />
      {!ready && overlay && placement && (
        <AgreementPages urls={view.pageImageUrls} signPage={view.signPage} placement={placement} only={[page]} signatureUrl={overlay} />
      )}
      {ready ? (
        <div className="flex flex-col gap-2">
          <MobileButton type="button" variant="secondary" onClick={open} disabled={!online}>Open signed PDF</MobileButton>
          <MobileButton type="button" onClick={onSend} disabled={!online}>Email customer a copy</MobileButton>
          {!online && <p className="text-mobile-label text-neutral-500">Needs signal.</p>}
          {openError && <p role="alert" className="text-mobile-label text-[var(--status-danger-fg)]">{openError}</p>}
        </div>
      ) : (
        !queued && <p className="flex items-center gap-2 text-mobile-support text-neutral-600"><Spinner size="sm" /> Preparing the signed PDF…</p>
      )}
      {queued && onUnable && (
        <button
          type="button"
          onClick={onUnable}
          className="interactive self-center rounded-md px-2 py-2 text-mobile-support font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline"
        >
          Can&apos;t get signature
        </button>
      )}
    </section>
  );
}

export function UnablePanel({ queued }: { queued: boolean }) {
  return (
    <p role="status" className="rounded-md bg-[var(--color-muted-bg)] px-3 py-2 text-mobile-support font-semibold text-charcoal">
      {queued ? QUEUED_MESSAGE : "Marked as can't sign — the office will follow up."}
    </p>
  );
}
