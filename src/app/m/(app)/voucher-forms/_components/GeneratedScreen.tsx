'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import { MobileApiError } from '@/lib/mobile/client';
import { openVoucherPdf } from './openPdf';
import CustomerCopyStep from './customerCopy/CustomerCopyStep';

/** Post-generate confirmation — the CCR's proof the voucher is issued. */
export default function GeneratedScreen({
  voucherNo,
  voucherId,
  queued = false,
  onDone,
}: {
  voucherNo: string;
  voucherId: number;
  /** Issue is queued offline behind its signatures — no PDF to open yet. */
  queued?: boolean;
  onDone: () => void;
}) {
  const [pdfError, setPdfError] = useState('');
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-[var(--color-surface)] p-4 py-8 text-center">
      <span className="flex size-20 items-center justify-center rounded-full bg-[var(--color-primary)]">
        <svg className="size-10 text-[var(--color-charcoal)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      </span>
      <div>
        <h1 className="text-lg font-semibold text-[var(--color-charcoal)]">{queued ? 'Signed — will sync' : 'Voucher generated'}</h1>
        <p className="mt-1 text-mobile-support text-neutral-600">
          {queued
            ? `${voucherNo} is saved on this phone. The PDF is issued as soon as the phone is back online.`
            : `${voucherNo} is signed and issued.`}
        </p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2">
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
              setPdfError(err instanceof MobileApiError ? err.message : 'Could not open the PDF.');
            });
          }}
          className="interactive flex min-h-12 w-full items-center justify-center rounded-lg border border-[var(--color-primary)] bg-[var(--color-primary)] text-mobile-body font-semibold text-[var(--color-charcoal)]"
        >
          View PDF
        </button>
        )}
      </div>
      {!queued && <CustomerCopyStep voucherId={voucherId} voucherNo={voucherNo} className="max-w-md" />}
      <div className="w-full max-w-xs">
        <Button type="button" size="lg" variant="secondary" className="w-full" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}
