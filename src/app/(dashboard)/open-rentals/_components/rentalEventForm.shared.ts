/* ----------------------------------------------------------------------------
 * Shared data + payload logic for the check-out / check-in capture form.
 *
 * Kept separate from RentalEventForm.tsx so the component file exports only
 * the component, keeping React Fast Refresh boundaries clean.
 * -------------------------------------------------------------------------- */

import { useState } from 'react';

export const FUEL_LEVELS = ['Empty', '1/4', '1/2', '3/4', 'Full'] as const;
export type FuelLevel = (typeof FUEL_LEVELS)[number];

export const VOUCHER_TYPES = ['Fuel', 'Damage', 'Cleaning', 'Late Return', 'Other'] as const;
export type VoucherType = (typeof VOUCHER_TYPES)[number];

export interface ChecklistState {
  tyres: boolean;
  body: boolean;
  interior: boolean;
  fuelCap: boolean;
  spare: boolean;
  docs: boolean;
}

export interface RentalEventFormValue {
  mileage: string;
  fuelLevel: FuelLevel;
  checklist: ChecklistState;
  notes: string;
  issueVoucher: boolean;
  voucherType: VoucherType;
  voucherAmount: string;
}

export const EMPTY_FORM: RentalEventFormValue = {
  mileage: '',
  fuelLevel: 'Full',
  checklist: { tyres: false, body: false, interior: false, fuelCap: false, spare: false, docs: false },
  notes: '',
  issueVoucher: false,
  voucherType: 'Fuel',
  voucherAmount: '',
};

interface RentalEventPayload {
  vehicleNumber: string;
  bookingId?: string;
  mileage?: number;
  fuelLevel?: string;
  checklist?: ChecklistState;
  notes?: string;
  issueVoucher?: boolean;
  voucherType?: string;
  voucherAmount?: number;
}

/** Build the API payload from the form value, omitting empty optionals. */
export function buildRentalPayload(
  vehicleNumber: string,
  value: RentalEventFormValue,
  bookingId?: string,
): RentalEventPayload {
  const payload: RentalEventPayload = {
    vehicleNumber,
    fuelLevel: value.fuelLevel,
    checklist: value.checklist,
  };
  if (bookingId) payload.bookingId = bookingId;
  const mileageNum = Number.parseInt(value.mileage, 10);
  if (!Number.isNaN(mileageNum)) payload.mileage = mileageNum;
  const trimmedNotes = value.notes.trim();
  if (trimmedNotes) payload.notes = trimmedNotes;
  if (value.issueVoucher) {
    payload.issueVoucher = true;
    payload.voucherType = value.voucherType;
    const amt = Number.parseFloat(value.voucherAmount);
    if (!Number.isNaN(amt)) payload.voucherAmount = amt;
  }
  return payload;
}

/** True once anything differs from the empty form (closing then asks "Discard changes?"). */
export function isRentalFormDirty(value: RentalEventFormValue): boolean {
  if (value.mileage.trim() !== '' || value.notes.trim() !== '' || value.voucherAmount.trim() !== '') return true;
  if (value.fuelLevel !== EMPTY_FORM.fuelLevel || value.issueVoucher !== EMPTY_FORM.issueVoucher) return true;
  if (value.voucherType !== EMPTY_FORM.voucherType) return true;
  return (Object.keys(EMPTY_FORM.checklist) as (keyof ChecklistState)[]).some(
    (k) => value.checklist[k] !== EMPTY_FORM.checklist[k],
  );
}

/** Form state controller hook — keeps the modal bodies tiny. */
export function useRentalEventForm() {
  const [value, setValue] = useState<RentalEventFormValue>(EMPTY_FORM);
  const reset = () => setValue(EMPTY_FORM);
  return { value, setValue, reset };
}
