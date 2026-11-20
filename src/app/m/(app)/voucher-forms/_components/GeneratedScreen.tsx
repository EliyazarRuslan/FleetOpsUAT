'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import { MobileApiError } from '@/lib/mobile/client';
import { openVoucherPdf } from './openPdf';
import CustomerCopyStep from './customerCopy/CustomerCopyStep';

interface GeneratedScreenProps {
  voucherNo: string;
  voucherId: number;
  /** Id for the heading — the sheet around it is labelled by it. */
  titleId: string;
  title: string;
  message: string;
  /** The issue is queued on the phone — no PDF to open or send yet. */
  queued?: boolean;
  actionLabel: string;
  onAction: () => void;
}

/**
 * The CCR's proof a PDF was issued — after any signed stage (interim) or the
 * last one (final): View PDF, the customer copy, then Continue / Done. While
 * the issue is still queued it says so and offers neither.
 */
export default function GeneratedScreen({ voucherNo, voucherId, titleId, title, message, queued = false, actionLabel, onAction }: GeneratedScreenProps) {
  const [pdfError, setPdfError] = useState('');
  return (
    <div className="flex flex-col items-center gap-4 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 text-center">
      <span className={`flex size-16 items-center justify-center rounded-full ${queued ? 'bg-[var(--status-warning-bg)]' : 'bg-[var(--color-primary)]'}`}>
        <svg className="size-8 text-[var(--color-charcoal)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      </span>
      <div>
        <p className="text-mobile-label font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">{voucherNo}</p>
        <h2 id={titleId} className="text-lg font-semibold text-[var(--color-charcoal)]">{title}</h2>
        <p className="mt-1 text-mobile-support text-neutral-600">{message}</p>
      </div>
      {pdfError && (
        <p role="alert" className="text-mobile-support text-[var(--color-danger)]">
          {pdfError}
        </p>
      )}
      {!queued && (
        <button
          type="button"
          onClick={() => {
            setPdfError('');
            openVoucherPdf(voucherId).catch((err: unknown) => {
              if (!(err instanceof MobileApiError)) console.error('[voucher-forms] open PDF failed', err);
              setPdfError(err instanceof MobileApiError ? err.message : 'Could not open the PDF.');
            });
          }}
          className="interactive flex min-h-12 w-full max-w-xs items-center justify-center rounded-md border border-[var(--color-primary)] bg-[var(--color-primary)] text-mobile-body font-semibold text-[var(--color-charcoal)]"
        >
          View PDF
        </button>
      )}
      {!queued && <CustomerCopyStep voucherId={voucherId} voucherNo={voucherNo} className="max-w-md" />}
      <div className="w-full max-w-xs">
        <Button type="button" size="lg" variant="secondary" className="w-full" onClick={onAction}>
          {actionLabel}
        </Button>
      </div>
    </div>
  );
}
