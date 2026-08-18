import SectionHeader from '@/components/mobile/SectionHeader';
import Input from '@/components/ui/Input';
import ErrorBox from './ErrorBox';
import type { FormState, SetField } from './types';

interface VehicleSectionProps {
  form: FormState;
  set: SetField;
  /** Plate rejected by the server (404 unknown vehicle). */
  vehicleError: string;
  /** Plate edits also clear the rejection, so they route through the page. */
  onVehicleNumberChange: (value: string) => void;
}

/** VEHICLE — the plate the SRT is attending plus the replacement pair. OBU and
 *  fuel type flow read-only from the fleet master via the plate lookup. */
export default function VehicleSection({
  form,
  set,
  vehicleError,
  onVehicleNumberChange,
}: VehicleSectionProps) {
  return (
    <>
      <SectionHeader title="Vehicle" />
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Vehicle No."
            inputSize="lg"
            value={form.vehicleNumber}
            onChange={(e) => onVehicleNumberChange(e.target.value.toUpperCase())}
            placeholder="e.g. GBC1234X"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={vehicleError ? true : undefined}
            required
          />

          <Input
            label="Vehicle Model"
            inputSize="lg"
            value={form.vehicleModel}
            onChange={(e) => set('vehicleModel', e.target.value)}
            placeholder="From fleet record"
          />
        </div>

        {vehicleError && <ErrorBox message={vehicleError} />}

        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Replacement Vehicle"
            inputSize="lg"
            value={form.replacementVehicle}
            onChange={(e) => set('replacementVehicle', e.target.value.toUpperCase())}
            placeholder="Optional"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
          />

          <Input
            label="Replacement Model"
            inputSize="lg"
            value={form.replacementVehicleModel}
            onChange={(e) => set('replacementVehicleModel', e.target.value)}
            placeholder="Optional"
          />
        </div>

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
            value={form.fuelType}
            readOnly
            placeholder="From fleet record"
          />
        </div>
      </div>
    </>
  );
}
