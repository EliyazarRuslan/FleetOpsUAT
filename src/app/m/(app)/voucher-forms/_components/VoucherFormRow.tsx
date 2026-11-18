'use client';

import { useState } from 'react';
import Link from 'next/link';
import StatusWordBadge from '@/components/mobile/kit/StatusWordBadge';
import { voucherFormRoute } from '@/lib/mobile/routes';
import { MobileApiError } from '@/lib/mobile/client';
import { fmtSgDateTime } from '@/lib/sgTime';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import { findVoucherTemplate } from './formHelpers';
import { openVoucherPdf } from './openPdf';
import { oldFormStatus, oldFormTitle, startedByLine, VOUCHER_FORM_STATUS } from './voucherList';

const ROW_CLASS =
  'interactive card flex min-h-14 w-full items-start gap-3 p-4 text-left hover:border-[var(--color-primary)]';

function RowBody({ form, viewerName }: { form: VehicleVoucherForm; viewerName: string }) {
  const template = findVoucherTemplate(form.voucherType);
  const startedBy = startedByLine(form, viewerName);
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-mobile-body font-bold tracking-label text-charcoal">{form.vehicleNumber ?? 'No vehicle yet'}</span>
        <span className="break-words text-mobile-support font-semibold text-charcoal">{template?.title ?? oldFormTitle(form.voucherType)}</span>
        <span className="break-words text-mobile-support text-neutral-600">
          {[form.voucherNo, form.company, fmtSgDateTime(form.createdAt)].filter(Boolean).join(' · ')}
        </span>
        {startedBy && <span className="break-words text-mobile-support font-semibold text-neutral-600">{startedBy}</span>}
      </span>
      <StatusWordBadge word={template ? VOUCHER_FORM_STATUS[form.status] : oldFormStatus(form)} className="mt-0.5" />
    </>
  );
}

/**
 * One vehicle voucher with its FULL template name (wrapped, never cut off).
 * A signed voucher opens its PDF (streamed through the authed mobile route —
 * the raw /uploads path renders as garbage where the front proxy mislabels
 * PDFs); a draft opens the editor — or, on a removed form, the old-form notice.
 * `viewerName` (the signed-in CCR) lets a voucher another CCR started say so.
 */
export default function VoucherFormRow({ form, viewerName = '' }: { form: VehicleVoucherForm; viewerName?: string }) {
  const signedPdf = form.status === 'SIGNED' && form.pdfUrl;
  const [pdfError, setPdfError] = useState('');

  if (signedPdf) {
    return (
      <>
        <button
          type="button"
          className={ROW_CLASS}
          onClick={() => {
            setPdfError('');
            openVoucherPdf(form.id).catch((err: unknown) => {
              setPdfError(err instanceof MobileApiError ? err.message : 'Could not open the PDF.');
            });
          }}
        >
          <RowBody form={form} viewerName={viewerName} />
        </button>
        {pdfError && (
          <p role="alert" className="mt-1 px-1 text-mobile-support text-[var(--color-danger)]">
            {pdfError}
          </p>
        )}
      </>
    );
  }

  return (
    <Link href={voucherFormRoute(form.id)} className={ROW_CLASS}>
      <RowBody form={form} viewerName={viewerName} />
    </Link>
  );
}
