'use client';

import type { ReactNode } from 'react';
import type { LimousineSubcon } from '@/lib/limousineSubconRates';
import { vehicleTypeOfCar } from '../_lib/newJob';
import type { AccountParts, AssignmentDetails, AssignmentType } from '../_lib/newJobAccountDraft';
import OptionPickerField from './OptionPickerField';
import { SubconPicker } from './SubconRatesTab';
import type { AccountPartsUpdate } from './useAccountParts';

const ASSIGNMENT_OPTIONS = [
  { value: 'IN_HOUSE', label: 'In-House' },
  { value: 'FARM_OUT', label: 'Farm-Out' },
] as const satisfies readonly { value: AssignmentType; label: string }[];

const MILEAGE_FIELDS = [['startMileage', 'Starting Mileage'], ['endMileage', 'End Mileage']] as const;

function InHouseDetails({ details, onDetails }: { details: AssignmentDetails; onDetails: (patch: (current: AssignmentDetails) => Partial<AssignmentDetails>) => void }) {
  return (
    <div className="grid gap-2">
      <h4 id="lj-assignment-heading" className="text-xs font-semibold text-ink">In-House Details</h4>
      <div className="grid grid-cols-3 gap-3">
        <OptionPickerField kind="DRIVER" label="Driver" required={false} value={details.driver} onChange={(driver) => onDetails(() => ({ driver }))} />
        <OptionPickerField kind="VEHICLE" label="Car" required={false} value={details.car} onChange={(car) => onDetails((current) => ({ car, model: vehicleTypeOfCar(car) ?? current.model }))} />
        <OptionPickerField kind="VEHICLE_TYPE" label="Vehicle Type" required={false} value={details.model} onChange={(model) => onDetails(() => ({ model }))} />
      </div>
      {/* Odometer readings — whole numbers only (non-digits are dropped as typed); half the width each. */}
      <div className="grid grid-cols-2 gap-3">
        {MILEAGE_FIELDS.map(([key, label]) => (
          <div key={key} className="flex flex-col gap-1.5">
            <label htmlFor={`lj-${key}`} className="label-th !text-2xs">{label}</label>
            <input id={`lj-${key}`} type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={7}
              value={details[key]}
              onChange={(event) => { const value = event.target.value.replace(/\D/g, '').slice(0, 7); onDetails(() => ({ [key]: value })); }}
              className="dashboard-control h-8 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-2 md:!text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Assignment and Vehicle: In-House (driver, car, vehicle type, mileage) or Farm-Out (sub-con, vehicle type, quotes). */
export default function AssignmentPanel({ parts, update, linkedSubcon, farmOutQuotes }: {
  parts: AccountParts;
  update: AccountPartsUpdate;
  linkedSubcon: LimousineSubcon | null;
  farmOutQuotes?: (pick: (subcon: LimousineSubcon) => void, selectedId: string | null) => ReactNode;
}) {
  const { assignmentType, assignmentDetails } = parts;
  const onDetails = (patch: (current: AssignmentDetails) => Partial<AssignmentDetails>) =>
    update((current) => ({ assignmentDetails: { ...current.assignmentDetails, ...patch(current.assignmentDetails) } }));
  const pickSubcon = (subcon: LimousineSubcon | null) => update({ subcon });
  return (
    <section aria-labelledby="lj-assignment-panel-heading" className="grid gap-3 rounded-lg border border-[var(--color-warm-border)] p-3">
      <h3 id="lj-assignment-panel-heading" className="text-xs font-semibold text-ink">Assignment and Vehicle</h3>
      <div className="grid gap-2">
        <h4 id="lj-assignment-type-heading" className="text-xs font-semibold text-ink">Assignment Type</h4>
        <div role="radiogroup" aria-labelledby="lj-assignment-type-heading" className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--color-warm-border)] p-1">
          {ASSIGNMENT_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={assignmentType === option.value}
              onClick={() => update({ assignmentType: option.value })}
              className={`interactive touch-hit rounded-md px-2 py-1.5 text-xs font-semibold ${assignmentType === option.value ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'text-neutral-700 hover:bg-neutral-100'}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {assignmentType === 'IN_HOUSE' ? <InHouseDetails details={assignmentDetails} onDetails={onDetails} /> : (
        <div className="grid gap-2">
          <h4 id="lj-farm-out-heading" className="text-xs font-semibold text-ink">Farm-Out Details</h4>
          <div className="grid grid-cols-2 gap-3">
            <SubconPicker compact label="Sub-Con" selected={linkedSubcon} onSelect={pickSubcon} />
            <OptionPickerField kind="VEHICLE_TYPE" label="Vehicle Type" required={false} value={assignmentDetails.carType} onChange={(carType) => onDetails(() => ({ carType }))} />
          </div>
          {farmOutQuotes?.(pickSubcon, linkedSubcon?.id || null)}
        </div>
      )}
    </section>
  );
}
