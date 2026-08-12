import Input from '@/components/ui/Input';
import CollapsibleSection from './CollapsibleSection';
import { FUEL_TYPE_OPTIONS } from './constants';
import type { FormState, FieldErrors } from './types';

/** VEHICLE labels. An Open-Close Rental visit is one trip carrying two rental
 *  vehicles — the job's vehicle is the Open Rental (delivered) and the
 *  replacement is the Close Rental (collected back) — so the plates are named
 *  by their leg instead of "Vehicle" / "Replacement". */
const LABELS = {
  standard: {
    vehicleNumber: 'Vehicle No.',
    vehicleModel: 'Vehicle Model',
    replacementVehicle: 'Replacement Vehicle',
    replacementVehicleModel: 'Replacement Model',
  },
  rental: {
    vehicleNumber: 'Open Rental Veh No',
    vehicleModel: 'Open Rental Veh Model',
    replacementVehicle: 'Close Rental Veh No',
    replacementVehicleModel: 'Close Rental Veh Model',
  },
} as const;

interface VehicleSectionProps {
  form: FormState;
  fieldErrors: FieldErrors;
  /** Planner marked replacement as not needed — hide the replacement fields. */
  hideReplacement: boolean;
  /** Open-Close Rental visit — label the plates by their rental leg. */
  rentalLabels: boolean;
}

export default function VehicleSection({
  form,
  fieldErrors,
  hideReplacement,
  rentalLabels,
}: VehicleSectionProps) {
  const labels = rentalLabels ? LABELS.rental : LABELS.standard;
  return (
    <CollapsibleSection title="Vehicle">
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

        {/* OBU + Fuel Type flow read-only from the fleet master. */}
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="OBU Number"
            inputSize="lg"
            value={form.obuNumber}
            readOnly
            placeholder="From fleet record"
          />

          <Input
            label="Fuel Type"
            inputSize="lg"
            value={FUEL_TYPE_OPTIONS.find((o) => o.value === form.fuelType)?.label ?? form.fuelType}
            readOnly
            placeholder="From fleet record"
          />
        </div>
      </div>
    </CollapsibleSection>
  );
}
