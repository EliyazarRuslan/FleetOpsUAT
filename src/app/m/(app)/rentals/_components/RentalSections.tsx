'use client';

import SummaryCard from '@/components/mobile/kit/SummaryCard';
import Input from '@/components/ui/Input';
import { cn } from '@/lib/utils';
import { CHECKLIST_ITEMS, FUEL_LEVEL_OPTIONS, checklistCount, type ChecklistKey, type ChecklistState } from '../_lib/rentalModes';

const TICK_CLASS = cn(
  'size-6 shrink-0 rounded border-neutral-500 text-[var(--color-primary)]',
  'focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
);

interface ReadingsProps {
  mileage: string;
  fuelLevel: string;
  onMileage: (v: string) => void;
  onFuel: (v: string) => void;
}

export function ReadingsFields({ mileage, fuelLevel, onMileage, onFuel }: ReadingsProps) {
  return (
    <div className="flex flex-col gap-4">
      <Input
        label="Mileage (km)"
        inputSize="lg"
        type="number"
        inputMode="numeric"
        min="0"
        value={mileage}
        onChange={(e) => onMileage(e.target.value.replace(/[^0-9]/g, ''))}
        placeholder="e.g. 45230"
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="fuelLevel" className="label-th">
          Fuel level
        </label>
        <select
          id="fuelLevel"
          value={fuelLevel}
          onChange={(e) => onFuel(e.target.value)}
          className={cn(
            'min-h-12 w-full rounded-md border border-neutral-300 bg-white px-3 text-mobile-body text-charcoal',
            'appearance-none transition-colors motion-reduce:transition-none',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
          )}
        >
          <option value="">Select fuel level…</option>
          {FUEL_LEVEL_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/**
 * Condition checklist with visible progress. Nothing is pre-ticked; an
 * unticked item is sent exactly as before (false) — it is never assumed good.
 */
export function ConditionChecklist({ checklist, onToggle }: { checklist: ChecklistState; onToggle: (key: ChecklistKey) => void }) {
  const { ticked, total } = checklistCount(checklist);
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="text-mobile-support text-neutral-700">
        Tick each item once you have checked it. Note any damage or missing items under Notes.
      </legend>
      <p className="mt-1 text-mobile-label font-semibold text-neutral-600" aria-live="polite">
        {ticked} of {total} ticked
      </p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {CHECKLIST_ITEMS.map(({ key, label }) => (
          <label
            key={key}
            className={cn(
              'interactive flex min-h-12 cursor-pointer select-none items-center gap-3 rounded-md border px-3 py-2',
              checklist[key]
                ? 'border-charcoal bg-[var(--color-primary-50)]'
                : 'border-[var(--color-warm-border)] bg-white hover:bg-[var(--color-muted-bg)]',
            )}
          >
            <input type="checkbox" checked={checklist[key]} onChange={() => onToggle(key)} className={TICK_CLASS} />
            <span className="text-mobile-body font-medium text-charcoal">{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface CustomerProps {
  prompt: string;
  customerName: string;
  customerConfirmed: boolean;
  onName: (v: string) => void;
  onConfirmed: (v: boolean) => void;
}

/** The customer confirmation stage — its own step, last before submit. */
export function CustomerConfirmation({ prompt, customerName, customerConfirmed, onName, onConfirmed }: CustomerProps) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-mobile-support text-neutral-700">{prompt}</p>
      <Input
        label="Customer name"
        inputSize="lg"
        value={customerName}
        onChange={(e) => onName(e.target.value)}
        placeholder="Name of person confirming"
        autoComplete="off"
      />
      <label className="interactive flex min-h-12 cursor-pointer select-none items-center gap-3 rounded-lg border border-[var(--color-warm-border)] bg-white px-3 py-3">
        <input
          type="checkbox"
          checked={customerConfirmed}
          onChange={(e) => onConfirmed(e.target.checked)}
          className={TICK_CLASS}
        />
        <span className="text-mobile-body font-medium text-charcoal">Customer confirmed the vehicle condition</span>
      </label>
    </div>
  );
}

interface VehicleStepProps {
  presetVehicle: string;
  presetDetailNo: string;
  vehicleNumber: string;
  vehicleError: string;
  onChange: (plate: string) => void;
}

/** The known assigned vehicle as a summary; otherwise the plate field. */
export function VehicleStep({ presetVehicle, presetDetailNo, vehicleNumber, vehicleError, onChange }: VehicleStepProps) {
  if (presetVehicle) {
    return (
      <SummaryCard
        title="Assigned vehicle"
        facts={[
          { label: 'Plate', value: presetVehicle },
          { label: 'Detail No.', value: presetDetailNo },
        ]}
      />
    );
  }
  return (
    <Input
      label="Vehicle No."
      inputSize="lg"
      value={vehicleNumber}
      onChange={(e) => onChange(e.target.value.toUpperCase())}
      placeholder="e.g. SGP1234A"
      autoCapitalize="characters"
      autoComplete="off"
      error={vehicleError}
      required
    />
  );
}

export function FormError({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-[var(--color-danger)]">
      {message}
    </p>
  );
}
