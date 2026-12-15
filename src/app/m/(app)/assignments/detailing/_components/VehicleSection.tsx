import { agreementStatusLabel } from '@/lib/agreementStatus';
import type { ReactNode } from 'react';
import Input from '@/components/ui/Input';
import DetailingFormSection from './DetailingFormSection';
import type { SectionView } from '../_lib/sectionStatus';
import { FUEL_TYPE_OPTIONS } from './constants';
import type { FormState, FieldErrors, SetField } from './types';
import MileageFields, { type MileageInfo } from './mileage/MileageFields';

/** VEHICLE labels. An Open-Close Rental visit is one trip carrying two rental
 *  vehicles — the job's vehicle is the Open Rental (delivered) and the
 *  replacement is the Close Rental (collected back) — so the plates are named
 *  by their leg instead of "Vehicle" / "Replacement". */
const LABELS = {
  standard: {
    vehicleNumber: 'Vehicle no.',
    vehicleModel: 'Vehicle model',
    replacementVehicle: 'Replacement vehicle',
    replacementVehicleModel: 'Replacement model',
    vepNumber: 'VEP no.',
    fuelType: 'Fuel type',
    replacementVepNumber: 'Repl. VEP no.',
    replacementFuelType: 'Repl. fuel type',
  },
  rental: {
    vehicleNumber: 'Open Rental veh no.',
    vehicleModel: 'Open Rental veh model',
    replacementVehicle: 'Close Rental veh no.',
    replacementVehicleModel: 'Close Rental veh model',
    vepNumber: 'Open Rental VEP no.',
    fuelType: 'Open Rental fuel type',
    replacementVepNumber: 'Close Rental VEP no.',
    replacementFuelType: 'Close Rental fuel type',
  },
} as const;

const VEP_MAX = 50;

const fuelLabel = (value: string): string =>
  FUEL_TYPE_OPTIONS.find((o) => o.value === value)?.label ?? value;

interface VehicleSectionProps {
  form: FormState;
  set: SetField;
  fieldErrors: FieldErrors;
  /** VEP inputs render read-only — job completed OR not started yet. */
  locked: boolean;
  /** Planner marked replacement as not needed — hide the replacement fields. */
  hideReplacement: boolean;
  /** Open-Close Rental visit — label the plates by their rental leg. */
  rentalLabels: boolean;
  /** Service mileage + this visit's reading, and the Start-sheet opener. */
  mileage: MileageInfo & { required: boolean; onEnter: () => void };
  /** Open state / status / summary from the page (absent = standalone, open). */
  view?: SectionView;
  /** Vehicle condition block (job marking), shown last. Not part of the section's status. */
  condition?: ReactNode;
  /** One line under the closed header saying where vehicle condition stands. Not part of the status or the summary. */
  conditionPeek?: string | null;
}

export default function VehicleSection({
  form,
  set,
  fieldErrors,
  locked,
  hideReplacement,
  rentalLabels,
  mileage,
  view,
  condition,
  conditionPeek,
}: VehicleSectionProps) {
  const labels = rentalLabels ? LABELS.rental : LABELS.standard;
  return (
    <DetailingFormSection
      id="vehicle"
      view={view}
      peek={conditionPeek ? <p className="m-0 text-mobile-support text-neutral-600">{conditionPeek}</p> : undefined}
    >
      {/* Every plate and model flows read-only from the planner — the CCR
          never retypes what was dispatched to them. */}
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Input
            label={labels.vehicleNumber}
            inputSize="lg"
            value={form.vehicleNumber}
            readOnly
            placeholder="From the job"
            error={fieldErrors.vehicleNumber}
            required
          />

          <Input
            label={labels.vehicleModel}
            inputSize="lg"
            value={form.vehicleModel}
            readOnly
            placeholder="From the job"
          />
        </div>

        <Input
          label="Agreement"
          inputSize="lg"
          value={form.agreementNo ?? ''}
          readOnly
          placeholder="Not on this job yet"
          hint={form.agreementNo ? agreementStatusLabel(form.agreementStatus) ?? undefined : undefined}
        />

        {/* Odometer for the job's vehicle — fleet service record beside the
            reading captured on the Start sheet. */}
        <MileageFields
          lastServiceKm={mileage.lastServiceKm}
          lastServiceDate={mileage.lastServiceDate}
          nextServiceKm={mileage.nextServiceKm}
          currentKm={mileage.currentKm}
          mileageRequired={mileage.required}
          onEnterMileage={mileage.onEnter}
        />

        {!hideReplacement && (
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={labels.replacementVehicle}
              inputSize="lg"
              value={form.replacementVehicle}
              readOnly
              placeholder="From the job"
            />

            <Input
              label={labels.replacementVehicleModel}
              inputSize="lg"
              value={form.replacementVehicleModel}
              readOnly
              placeholder="From the job"
            />
          </div>
        )}

        {/* VEP is CCR-typed (the fleet master has no VEP number); fuel type
            flows read-only from the fleet master for BOTH plates. */}
        <div className="grid grid-cols-2 gap-3">
          <Input
            label={labels.vepNumber}
            inputSize="lg"
            value={form.vepNumber}
            onChange={(e) => set('vepNumber', e.target.value)}
            readOnly={locked}
            maxLength={VEP_MAX}
            placeholder="e.g. VEP12345"
          />

          <Input
            label={labels.fuelType}
            inputSize="lg"
            value={fuelLabel(form.fuelType)}
            readOnly
            placeholder="From fleet record"
          />
        </div>

        {!hideReplacement && (
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={labels.replacementVepNumber}
              inputSize="lg"
              value={form.replacementVepNumber}
              onChange={(e) => set('replacementVepNumber', e.target.value)}
              readOnly={locked}
              maxLength={VEP_MAX}
              placeholder="e.g. VEP12345"
            />

            <Input
              label={labels.replacementFuelType}
              inputSize="lg"
              value={fuelLabel(form.replacementFuelType)}
              readOnly
              placeholder="From fleet record"
            />
          </div>
        )}

        {condition}
      </div>
    </DetailingFormSection>
  );
}
