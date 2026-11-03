// Per-leg lock helpers for the voucher draft autosave (plan Task 1.7).
import { isLockedKey, stripLockedKeys, type SectionLocks } from '@/lib/vehicleVouchers/sectionLocks';
import type { VehicleVoucherForm, VoucherFormData } from '@/lib/vehicleVouchers/types';

/**
 * The autosave body: signed legs' keys are stripped (the server keeps its
 * stored values for them), so a full-form save never trips SECTION_LOCKED.
 */
export function draftPayload(
  formData: VoucherFormData,
  locks: SectionLocks | undefined,
): { formData: VoucherFormData; mode: 'autosave' } {
  return { formData: stripLockedKeys(formData, locks), mode: 'autosave' };
}

/** Shown when an autosave reached the server after a leg was signed and its changes there were dropped. */
export const DROPPED_SECTIONS_NOTICE = 'Some changes to signed parts were not saved';

/** The PATCH answer = the voucher plus `droppedSections`; split them so only the voucher is cached. */
export function splitSaveResponse(data: VehicleVoucherForm & { droppedSections?: unknown }): {
  form: VehicleVoucherForm;
  droppedSections: string[];
} {
  const { droppedSections, ...form } = data;
  const dropped = Array.isArray(droppedSections) ? droppedSections.filter((s): s is string => typeof s === 'string') : [];
  return { form, droppedSections: dropped };
}

/** Local edits with the server's values on top for every locked (signed) leg — those fields are read-only. */
export function withLockedValues(formData: VoucherFormData, form: VehicleVoucherForm | undefined): VoucherFormData {
  const locks = form?.sectionLocks;
  if (!form || !locks || Object.keys(locks).length === 0) return formData;
  const lockedEntries = Object.entries(form.formData ?? {}).filter(([key]) => isLockedKey(key, locks));
  const unlocked = Object.entries(formData).filter(([key]) => !isLockedKey(key, locks));
  return Object.fromEntries([...unlocked, ...lockedEntries]);
}
