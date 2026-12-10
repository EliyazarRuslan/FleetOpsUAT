/**
 * Starting a Close rental voucher (rental voucher split, 2026-12-10).
 *
 * A Close follows the Open voucher of the same car: it records that voucher's
 * VF number at `details.openVoucherNo`, and starts with the Open's checklist
 * answers on its blank rows. A car whose Open is not signed yet cannot be
 * closed (the caller answers 409 OPEN_VOUCHER_UNSIGNED); a car with no Open
 * on record is closed all the same, saying so.
 */
import { getReadPool, sql } from '@/lib/db';
import { OPEN_VOUCHER_FIELD_KEY, rentalLegOf } from '@/lib/vehicleVouchers/rentalLegs';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import { isAnswered } from '@/lib/vehicleVouchers/stages';
import type { PrefillKey, VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { carryRowsBetween } from '@/app/m/(app)/voucher-forms/_components/stageAutofill';
import { findOpenForClose, type OpenLink } from '@/server/rentalVouchers/openLink';
import { findTemplate } from '@/server/vehicleVoucherForms/store';
import { parseFormData, type VoucherRow } from '@/server/vehicleVoucherForms/voucherRows';

/** What `details.openVoucherNo` says when the car has no Open voucher. */
export const NO_OPEN_VOUCHER_TEXT = 'No open voucher on record';

const LINK_KEY = voucherFieldValueKey('details', OPEN_VOUCHER_FIELD_KEY);

export type CloseCreationPrep =
  | { ok: true; formData: VoucherFormData; link: OpenLink }
  | { ok: false; voucherNo: string };

/** True for a one-leg Close rental type id. */
export const isCloseLegType = (voucherType: string): boolean => rentalLegOf(voucherType) === 'close';

async function readOpenRow(voucherId: number): Promise<Pick<VoucherRow, 'voucher_type' | 'form_data'> | null> {
  const pool = await getReadPool();
  const result = await pool.request()
    .input('id', sql.Int, voucherId)
    .query<VoucherRow>('SELECT voucher_type, form_data FROM fc_vehicle_voucher_forms WHERE id = @id');
  return result.recordset[0] ?? null;
}

/** The Close form paired with an Open voucher's form: the same template for a two-section voucher, else the Close leg of the same term and class. */
const closeTypeFor = (openType: string): string => (rentalLegOf(openType) === 'open' ? openType.replace('-open-', '-close-') : openType);

/** Details the Close takes from the Open of the same car: who hired it and what it is (never its plate). */
const CARRIED_DETAILS: readonly PrefillKey[] = ['hirerName', 'vehicleModel'];

/** The Open's hirer and make / model on the Close's blank details (C1): the car's own, not the job's. */
function carriedDetails(openTemplate: VoucherTemplate, openData: VoucherFormData, formData: VoucherFormData): VoucherFormData {
  const fields = openTemplate.sections.find((s) => s.key === 'details')?.fields ?? [];
  const keys = fields.filter((f) => f.prefill && CARRIED_DETAILS.includes(f.prefill)).map((f) => voucherFieldValueKey('details', f.key));
  return Object.fromEntries(keys.filter((key) => isAnswered(openData[key]) && !isAnswered(formData[key])).map((key) => [key, openData[key]]));
}

/** The signed Open's checklist answers and details, for the Close's blank rows. Empty when either form is unreadable. */
async function carriedAnswers(voucherId: number, formData: VoucherFormData): Promise<VoucherFormData> {
  const open = await readOpenRow(voucherId);
  if (!open) return {};
  const openTemplate = findTemplate(open.voucher_type);
  const openSection = openTemplate?.sections.find((s) => s.key === 'open');
  const closeSection = findTemplate(closeTypeFor(open.voucher_type))?.sections.find((s) => s.key === 'close');
  if (!openTemplate || !openSection || !closeSection) return {};
  const openData = parseFormData(open.form_data);
  // Open's answers come from the Open voucher's data; rows already in `formData` are never overwritten.
  return {
    ...carriedDetails(openTemplate, openData, formData),
    ...carryRowsBetween(openSection, closeSection, { ...openData, ...formData }),
  };
}

/**
 * The form data a new Close voucher starts with, or the refusal when the
 * car's Open is unsigned.
 */
export async function prepareCloseCreation(plate: string, formData: VoucherFormData): Promise<CloseCreationPrep> {
  const link = await findOpenForClose(plate);
  if (link.kind === 'unsigned') return { ok: false, voucherNo: link.voucherNo };
  if (link.kind === 'none') {
    return { ok: true, link, formData: { ...formData, [LINK_KEY]: NO_OPEN_VOUCHER_TEXT } };
  }
  const carried = await carriedAnswers(link.voucherId, formData);
  return { ok: true, link, formData: { ...formData, ...carried, [LINK_KEY]: link.voucherNo } };
}
