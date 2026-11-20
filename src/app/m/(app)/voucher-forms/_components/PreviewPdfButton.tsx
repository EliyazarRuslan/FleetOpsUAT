'use client';

import { useState } from 'react';
import { MobileApiError } from '@/lib/mobile/client';
import { useOnline } from '@/lib/mobile/useOnline';
import { openPdfFrom } from './openPdf';
import { fetchPreviewPdf, PREVIEW_OFFLINE_MESSAGE, previewErrorMessage } from './previewPdf';

interface PreviewPdfButtonProps {
  voucherId: number;
  voucherNo: string;
  /** Saves what is on screen first (the page passes `draft.flushNow`), so the preview matches it. */
  beforeFetch: () => Promise<void>;
  /** The page holds the preview back (e.g. the draft is only saved on the phone, so the server's answers are older). */
  disabled?: boolean;
  /** Shown under the button while `disabled` — why the preview is held. */
  disabledReason?: string;
}

function EyeIcon() {
  return (
    <svg aria-hidden className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12s3.75-6.75 9.75-6.75S21.75 12 21.75 12s-3.75 6.75-9.75 6.75S2.25 12 2.25 12z" />
      <circle cx="12" cy="12" r="2.75" />
    </svg>
  );
}

/**
 * "Preview PDF" on a stage still to sign: the whole voucher as it stands,
 * watermarked DRAFT, opened like the issued PDF — so the customer can read
 * what they are about to sign. Needs a connection; nothing is stored.
 */
export default function PreviewPdfButton({ voucherId, voucherNo, beforeFetch, disabled = false, disabledReason }: PreviewPdfButtonProps) {
  const online = useOnline();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const reason = !online ? PREVIEW_OFFLINE_MESSAGE : disabled ? disabledReason : undefined;

  function preview() {
    setError('');
    setLoading(true);
    // The tab opens inside the tap; the save and the fetch follow, in that order.
    openPdfFrom(async () => {
      await beforeFetch();
      return fetchPreviewPdf(voucherId, voucherNo);
    })
      .catch((err: unknown) => {
        if (!(err instanceof MobileApiError)) console.error('[voucher-forms] preview failed', err);
        setError(previewErrorMessage(err));
      })
      .finally(() => setLoading(false));
  }

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={preview}
        disabled={disabled || !online || loading}
        className="interactive flex min-h-12 w-full items-center justify-center gap-2 rounded-md border border-[var(--color-warm-border)] bg-white px-4 text-mobile-body font-semibold text-charcoal disabled:cursor-not-allowed disabled:opacity-50"
      >
        <EyeIcon />
        {loading ? 'Preparing…' : 'Preview PDF'}
      </button>
      {reason && <p className="text-mobile-label text-neutral-600">{reason}</p>}
      {error && (
        <p role="alert" className="rounded-md bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support font-medium text-[var(--status-danger-fg)]">
          {error}
        </p>
      )}
    </div>
  );
}
