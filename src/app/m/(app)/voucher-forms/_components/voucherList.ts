import type { StatusWord } from '@/lib/mobile/statusLanguage';
import type { VehicleVoucherForm, VoucherStatus } from '@/lib/vehicleVouchers/types';

/** Signed vehicle-document status words — a draft is never "issued". */
export const VOUCHER_FORM_STATUS: Readonly<Record<VoucherStatus, StatusWord>> = {
  DRAFT: { label: 'Draft — not issued', tone: 'warning', detail: 'Still being filled in. Continue it to collect signatures and issue.' },
  SIGNED: { label: 'Signed · issued', tone: 'success', detail: 'Signed and issued. Tap to open the PDF.' },
  VOID: { label: 'Void', tone: 'neutral', detail: 'This voucher was voided.' },
};

/** A voucher saved on one of the nine removed forms: listed, never continued. */
export function oldFormStatus(form: Pick<VehicleVoucherForm, 'status' | 'pdfUrl'>): StatusWord {
  return {
    label: 'Old form',
    tone: 'neutral',
    detail: form.status === 'SIGNED' && form.pdfUrl
      ? 'Issued on an old form. Tap to open the PDF.'
      : 'Started on an old form. It can no longer be continued.',
  };
}

/** Readable name for a voucher whose form was removed (its template no longer exists). */
export function oldFormTitle(voucherType: string): string {
  if (voucherType.startsWith('swop-')) return 'Vehicle Exchange Form (old)';
  if (voucherType.startsWith('ccr-')) return 'Rental Voucher (old)';
  return 'Voucher (old)';
}

/** Drafts first (newest first, as served) so unfinished work is continued before new work starts. */
export function splitVoucherForms(forms: readonly VehicleVoucherForm[]) {
  return {
    drafts: forms.filter((f) => f.status === 'DRAFT'),
    finished: forms.filter((f) => f.status !== 'DRAFT'),
  };
}
