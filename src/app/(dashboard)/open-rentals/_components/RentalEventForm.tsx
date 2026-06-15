'use client';

import { useState } from 'react';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';

/* ----------------------------------------------------------------------------
 * Shared check-out / check-in capture form.
 *
 * Used by both CheckOutModal (Open Rentals) and CheckInModal (Close Rentals).
 * Owns local form state and exposes the assembled payload via `onChange`.
 * The parent owns submission + mutation wiring.
 * -------------------------------------------------------------------------- */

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

const CHECKLIST_ITEMS: { key: keyof ChecklistState; label: string }[] = [
  { key: 'tyres', label: 'Tyres' },
  { key: 'body', label: 'Body' },
  { key: 'interior', label: 'Interior' },
  { key: 'fuelCap', label: 'Fuel cap' },
  { key: 'spare', label: 'Spare' },
  { key: 'docs', label: 'Documents' },
];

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

interface RentalEventFormProps {
  value: RentalEventFormValue;
  onChange: (next: RentalEventFormValue) => void;
  disabled?: boolean;
}

export default function RentalEventForm({ value, onChange, disabled }: RentalEventFormProps) {
  // Immutable patch helper — never mutate the incoming value.
  const patch = (partial: Partial<RentalEventFormValue>) => onChange({ ...value, ...partial });

  const toggleChecklist = (key: keyof ChecklistState) =>
    patch({ checklist: { ...value.checklist, [key]: !value.checklist[key] } });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Mileage (km)"
          type="number"
          min="0"
          step="1"
          inputMode="numeric"
          value={value.mileage}
          onChange={(e) => patch({ mileage: e.target.value })}
          placeholder="e.g. 45210"
          disabled={disabled}
        />
        <Select
          label="Fuel Level"
          value={value.fuelLevel}
          onChange={(e) => patch({ fuelLevel: e.target.value as FuelLevel })}
          disabled={disabled}
          options={FUEL_LEVELS.map((f) => ({ label: f, value: f }))}
        />
      </div>

      <fieldset className="space-y-2" disabled={disabled}>
        <legend className="label-th">Condition checklist</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {CHECKLIST_ITEMS.map((item) => (
            <label
              key={item.key}
              className="flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-700 transition-colors hover:bg-neutral-50"
            >
              <input
                type="checkbox"
                checked={value.checklist[item.key]}
                onChange={() => toggleChecklist(item.key)}
                disabled={disabled}
                className="size-4 rounded border-neutral-300 text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
              />
              {item.label}
            </label>
          ))}
        </div>
      </fieldset>

      <Textarea
        label="Notes"
        rows={3}
        value={value.notes}
        onChange={(e) => patch({ notes: e.target.value })}
        placeholder="Any observations, damage details, or remarks…"
        disabled={disabled}
      />

      <div className="rounded-lg border border-neutral-200 bg-neutral-50/60 p-3">
        <label className="flex items-center gap-2 text-sm font-medium text-charcoal">
          <input
            type="checkbox"
            checked={value.issueVoucher}
            onChange={(e) => patch({ issueVoucher: e.target.checked })}
            disabled={disabled}
            className="size-4 rounded border-neutral-300 text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
          />
          Issue voucher
        </label>

        {value.issueVoucher && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Voucher Type"
              value={value.voucherType}
              onChange={(e) => patch({ voucherType: e.target.value as VoucherType })}
              disabled={disabled}
              options={VOUCHER_TYPES.map((t) => ({ label: t, value: t }))}
            />
            <Input
              label="Amount (SGD)"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={value.voucherAmount}
              onChange={(e) => patch({ voucherAmount: e.target.value })}
              placeholder="e.g. 50.00"
              disabled={disabled}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** Form state controller hook — keeps the modal bodies tiny. */
export function useRentalEventForm() {
  const [value, setValue] = useState<RentalEventFormValue>(EMPTY_FORM);
  const reset = () => setValue(EMPTY_FORM);
  return { value, setValue, reset };
}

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
