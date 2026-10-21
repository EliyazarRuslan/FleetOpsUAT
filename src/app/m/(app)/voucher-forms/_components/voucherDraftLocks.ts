// Per-leg lock helpers for the voucher draft autosave (plan Task 1.7).
import { isLockedKey, stripLockedKeys, type SectionLocks } from '@/lib/vehicleVouchers/sectionLocks';
import type { VehicleVoucherForm, VoucherFormData } from '@/lib/vehicleVouchers/types';

/** Shown when the server refused an edit to a leg that was signed meanwhile (409 SECTION_LOCKED). */
export const SECTION_LOCKED_SAVE_ERROR =
  'Part of this voucher was signed and is now locked — changes to that part were not saved.';

/**
 * The autosave body: signed legs' keys are stripped (the server keeps its
 * stored values for them), so a full-form save never trips SECTION_LOCKED.
 */
export function draftPayload(formData: VoucherFormData, locks: SectionLocks | undefined): { formData: VoucherFormData } {
  return { formData: stripLockedKeys(formData, locks) };
}

/** Local edits with the server's values on top for every locked (signed) leg — those fields are read-only. */
export function withLockedValues(formData: VoucherFormData, form: VehicleVoucherForm | undefined): VoucherFormData {
  const locks = form?.sectionLocks;
  if (!form || !locks || Object.keys(locks).length === 0) return formData;
  const lockedEntries = Object.entries(form.formData ?? {}).filter(([key]) => isLockedKey(key, locks));
  const unlocked = Object.entries(formData).filter(([key]) => !isLockedKey(key, locks));
  return Object.fromEntries([...unlocked, ...lockedEntries]);
}
