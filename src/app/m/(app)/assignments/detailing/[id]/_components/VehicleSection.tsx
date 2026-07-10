import Input from '@/components/ui/Input';
import { cn } from '@/lib/utils';
import SectionHeader from './SectionHeader';
import { FUEL_TYPE_OPTIONS } from './constants';
import type { FormState, SetField, FieldErrors } from './types';

interface VehicleSectionProps {
  form: FormState;
  set: SetField;
  isCompleted: boolean;
  fieldErrors: FieldErrors;
}

export default function VehicleSection({ form, set, isCompleted, fieldErrors }: VehicleSectionProps) {
  return (
    <>
      <SectionHeader title="Vehicle" />
      <div className="flex flex-col gap-4">
        <Input
          label="Vehicle No."
          inputSize="lg"
          value={form.vehicleNumber}
          onChange={(e) => set('vehicleNumber', e.target.value)}
          readOnly={isCompleted}
          placeholder="e.g. SGP1234A"
          error={fieldErrors.vehicleNumber}
          required
        />

        <Input
          label="Vehicle Model"
          inputSize="lg"
          value={form.vehicleModel}
          onChange={(e) => set('vehicleModel', e.target.value)}
          readOnly={isCompleted}
          placeholder="e.g. Toyota Vios"
        />

        <Input
          label="Replacement Vehicle"
          inputSize="lg"
          value={form.replacementVehicle}
          onChange={(e) => set('replacementVehicle', e.target.value)}
          readOnly={isCompleted}
          placeholder="e.g. SGP5678B"
        />

        <Input
          label="Replacement Model"
          inputSize="lg"
          value={form.replacementVehicleModel}
          onChange={(e) => set('replacementVehicleModel', e.target.value)}
          readOnly={isCompleted}
          placeholder="e.g. Honda Jazz"
        />

        <Input
          label="OBU Number"
          inputSize="lg"
          type="number"
          inputMode="numeric"
          value={form.obuNumber}
          onChange={(e) => set('obuNumber', e.target.value)}
          readOnly={isCompleted}
          placeholder="On-board unit number"
        />

        <div className="flex flex-col gap-1.5">
          <label htmlFor="fuelType" className="label-th">Fuel Type</label>
          <select
            id="fuelType"
            value={form.fuelType}
            onChange={(e) => set('fuelType', e.target.value)}
            disabled={isCompleted}
            className={cn(
              'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
              'appearance-none transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
              isCompleted && 'bg-neutral-50 text-neutral-600',
            )}
          >
            <option value="">Select fuel type…</option>
            {FUEL_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
      </div>
    </>
  );
}
