// Test fixtures: filled one-leg rental vouchers (Open / Close) for the Executive PDF.
// Made-up data only — never a real customer.
import type { VehicleVoucherForm, VoucherFormData, VoucherTypeId } from '@/lib/vehicleVouchers/types';

/** Every short-term checklist row answered (12). */
const ST_ANSWERS: Record<string, string> = {
  remoteKeySet: 'Qty 1', digitalCard: 'No', spareTyre: 'Yes', carJackTools: 'Yes', breakdownSign: 'Yes', mirror: 'OK',
  floorMats: 'All', cleanliness: 'Yes', cam: 'Front & rear', sd: 'OK', aircon: 'OK', seat: 'OK',
};

const DETAILS: VoucherFormData = {
  'details.hirer': 'Northbay Logistics Pte Ltd',
  'details.makeModel': 'Mazda 3 4DR 1.5 AT M-HEV Classic Plus',
  'details.vehicleRegNo': 'SPC9289U',
};

/** The stage's answers keyed `${leg}.${field}`. */
function stageAnswers(leg: 'open' | 'close', time: string, remarks: string): VoucherFormData {
  const rows = Object.fromEntries(Object.entries(ST_ANSWERS).map(([key, value]) => [`${leg}.${key}`, value]));
  return {
    ...rows,
    [`${leg}.date`]: '2026-12-09',
    [`${leg}.time`]: time,
    [`${leg}.remarks`]: remarks,
    [`${leg}.ack`]: true,
    [`${leg}.staff`]: 'Ahmad Tan',
  };
}

export function legForm(
  voucherType: VoucherTypeId,
  extra: VoucherFormData = {},
  opts: { voucherNo?: string; signed?: boolean } = {},
): VehicleVoucherForm {
  const leg = voucherType.includes('-close-') ? 'close' : 'open';
  return {
    id: 93, voucherNo: opts.voucherNo ?? 'VF-000093', voucherType, status: 'SIGNED', jobId: 'cmxfegg3849k2v7q0001',
    vehicleNumber: 'SPC9289U', company: 'Northbay Logistics Pte Ltd',
    formData: {
      ...DETAILS,
      ...stageAnswers(leg, leg === 'open' ? '08:56' : '17:40', leg === 'open' ? 'Small scuff on rear bumper noted at hand-over.' : 'Returned clean.'),
      ...extra,
    },
    signatures: opts.signed === false ? [] : [
      { slotKey: `${leg}-hirer`, name: 'Lim Wei Ming', url: '/uploads/sig.png', signedAt: '2026-12-09T00:58:00.000Z' },
    ],
    pdfUrl: null, createdByName: 'Ahmad Tan', createdAt: '2026-12-09T00:56:00.000Z', updatedAt: null, signedAt: null,
  };
}

/** A Close voucher that follows `openNo` (or carries the "none" text the server stores). */
export function closeForm(openNo: string, voucherNo = 'VF-000101'): VehicleVoucherForm {
  return legForm('rental-st-close-passenger', { 'details.openVoucherNo': openNo }, { voucherNo });
}
