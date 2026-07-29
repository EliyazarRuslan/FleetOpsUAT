import Input from '@/components/ui/Input';
import CollapsibleSection from './CollapsibleSection';
import { FUEL_TYPE_OPTIONS } from './constants';
import type { FormState, SetField, FieldErrors } from './types';

interface VehicleSectionProps {
  form: FormState;
  set: SetField;
  /** Fields render read-only — job completed OR not started yet. */
  locked: boolean;
  fieldErrors: FieldErrors;
  /** Planner marked replacement as not needed — hide the replacement fields. */
  hideReplacement: boolean;
}

export default function VehicleSection({
  form,
  set,
  locked,
  fieldErrors,
  hideReplacement,
}: VehicleSectionProps) {
  return (
    <>
      <CollapsibleSection title="Vehicle">
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Vehicle No."
            inputSize="lg"
            value={form.vehicleNumber}
            onChange={(e) => set('vehicleNumber', e.target.value)}
            readOnly={locked}
            placeholder="e.g. SGP1234A"
            error={fieldErrors.vehicleNumber}
            required
          />

          <Input
            label="Vehicle Model"
            inputSize="lg"
            value={form.vehicleModel}
            onChange={(e) => set('vehicleModel', e.target.value)}
            readOnly={locked}
            placeholder="e.g. Toyota Vios"
          />
        </div>

        {!hideReplacement && (
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Replacement Vehicle"
              inputSize="lg"
              value={form.replacementVehicle}
              onChange={(e) => set('replacementVehicle', e.target.value)}
              readOnly={locked}
              placeholder="e.g. SGP5678B"
            />

            <Input
              label="Replacement Model"
              inputSize="lg"
              value={form.replacementVehicleModel}
              onChange={(e) => set('replacementVehicleModel', e.target.value)}
              readOnly={locked}
              placeholder="e.g. Honda Jazz"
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
    </>
  );
}
