import Input from '@/components/ui/Input';
import { cn } from '@/lib/utils';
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

        <div className="grid grid-cols-2 gap-3">
          <Input
            label="OBU Number"
            inputSize="lg"
            type="number"
            inputMode="numeric"
            value={form.obuNumber}
            onChange={(e) => set('obuNumber', e.target.value)}
            readOnly={locked}
            placeholder="OBU number"
          />

          <div className="flex flex-col gap-1.5">
            <label htmlFor="fuelType" className="label-th">Fuel Type</label>
            <select
              id="fuelType"
              value={form.fuelType}
              onChange={(e) => set('fuelType', e.target.value)}
              disabled={locked}
              className={cn(
                'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
                'appearance-none transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
                locked && 'bg-neutral-50 text-neutral-600',
              )}
            >
              <option value="">Select fuel type…</option>
              {FUEL_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </CollapsibleSection>
    </>
  );
}
