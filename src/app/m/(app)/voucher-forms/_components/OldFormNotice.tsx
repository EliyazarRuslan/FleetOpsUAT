'use client';

import { useState } from 'react';
import Link from 'next/link';
import StatusWordBadge from '@/components/mobile/kit/StatusWordBadge';
import { MobileApiError } from '@/lib/mobile/client';
import { FORM_RETIRED_MESSAGE } from '@/lib/vehicleVouchers/retired';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import { openVoucherPdf } from './openPdf';
import { oldFormStatus, oldFormTitle } from './voucherList';

const ACTION_CLASS =
  'interactive flex min-h-12 w-full items-center justify-center rounded-md border border-[var(--color-primary)] bg-[var(--color-primary)] text-mobile-body font-semibold text-[var(--color-charcoal)]';

function OpenPdfAction({ voucherId }: { voucherId: number }) {
  const [pdfError, setPdfError] = useState('');
  return (
    <>
      <button
        type="button"
        className={ACTION_CLASS}
        onClick={() => {
          setPdfError('');
          openVoucherPdf(voucherId).catch((err: unknown) => {
            setPdfError(err instanceof MobileApiError ? err.message : 'Could not open the PDF.');
          });
        }}
      >
        Open PDF
      </button>
      {pdfError && (
        <p role="alert" className="text-mobile-support text-[var(--color-danger)]">
          {pdfError}
        </p>
      )}
    </>
  );
}

/**
 * A voucher saved on one of the nine removed forms. There is no form to show:
 * a signed one keeps its stored PDF (a file, never re-rendered); a draft can no
 * longer be continued, so the CCR is sent to start a new voucher instead.
 */
export default function OldFormNotice({ form }: { form: VehicleVoucherForm }) {
  const issued = form.status === 'SIGNED' && Boolean(form.pdfUrl);
  return (
    <section aria-label="Old form" className="card flex flex-col gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="m-0 break-words text-mobile-body font-semibold text-[var(--color-charcoal)]">
            {oldFormTitle(form.voucherType)}
          </h2>
          <p className="m-0 font-mono text-mobile-support text-neutral-600">
            {[form.voucherNo, form.vehicleNumber].filter(Boolean).join(' · ')}
          </p>
        </div>
        <StatusWordBadge word={oldFormStatus(form)} className="mt-0.5" />
      </div>

      {issued ? (
        <>
          <div>
            <p className="m-0 text-mobile-body font-semibold text-[var(--color-charcoal)]">Issued on an old form</p>
            <p className="m-0 text-mobile-support text-neutral-600">The signed PDF is kept exactly as it was issued.</p>
          </div>
          <OpenPdfAction voucherId={form.id} />
        </>
      ) : (
        <>
          <p role="status" className="m-0 text-mobile-body text-[var(--color-charcoal)]">
            {FORM_RETIRED_MESSAGE}
          </p>
          <Link href="/m/voucher-forms" className={ACTION_CLASS}>
            Start a new voucher
          </Link>
        </>
      )}
    </section>
  );
}
