export type VoucherType = 'RECOVERY' | 'EXCHANGE';

export interface VoucherForm {
  type: VoucherType;
  breakdownId: string;
  jobId: string;
  customerCode: string;
  customerName: string;
  vehicleId: string;
  amount: string;
  validUntil: string;
  notes: string;
}

export const EMPTY_VOUCHER: VoucherForm = {
  type: 'RECOVERY', breakdownId: '', jobId: '', customerCode: '', customerName: '', vehicleId: '', amount: '', validUntil: '', notes: '',
};

const TEXT_KEYS = ['breakdownId', 'jobId', 'customerCode', 'customerName', 'vehicleId', 'notes'] as const;

export function isVoucherDirty(form: VoucherForm): boolean {
  return (Object.keys(EMPTY_VOUCHER) as (keyof VoucherForm)[]).some((k) => form[k] !== EMPTY_VOUCHER[k]);
}

/** POST /api/vouchers body: trimmed non-empty fields only, in a stable key order. */
export function voucherPayload(form: VoucherForm): Record<string, unknown> {
  const payload: Record<string, unknown> = { type: form.type };
  for (const key of TEXT_KEYS) {
    const v = form[key].trim();
    if (v && key !== 'notes') payload[key] = v;
  }
  const amount = parseFloat(form.amount);
  if (form.amount.trim() && Number.isFinite(amount) && amount >= 0) payload.amount = amount;
  // End of the Singapore day picked — the offset is stated so expiry doesn't shift with the device zone.
  if (form.validUntil.trim()) payload.validUntil = new Date(`${form.validUntil}T23:59:59+08:00`).toISOString();
  if (form.notes.trim()) payload.notes = form.notes.trim();
  return payload;
}
