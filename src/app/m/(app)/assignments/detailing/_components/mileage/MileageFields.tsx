import Input from '@/components/ui/Input';
import { formatKm } from '@/lib/mileage';
import ServiceGauge from './ServiceGauge';

export interface MileageInfo {
  lastServiceKm: number | null;
  lastServiceDate: string | null;
  nextServiceKm: number | null;
  /** This visit's Start reading (or the job's latest); null until captured. */
  currentKm: number | null;
}

/** Recovery lane: Current Mileage is typed in the Vehicle section (no Start-sheet reading). */
export interface EditableMileage {
  value: string;
  onChange: (raw: string) => void;
  error?: string;
}

interface MileageFieldsProps extends MileageInfo {
  /** The visit is not started and needs a reading (recovery lane is exempt). */
  mileageRequired: boolean;
  onEnterMileage: () => void;
  editable?: EditableMileage;
}

/** One column spanning the parent's three rows. */
const CELL = 'row-span-3 grid grid-rows-subgrid gap-y-1.5 [&>label]:self-end';

const kmText = (km: number | null) => (km != null ? `${formatKm(km)} km` : '');

/**
 * Last Servicing Mileage (fleet master, read-only) beside Current Mileage
 * (keyed in on the Start sheet, read-only here once captured). Before Start
 * the Current slot is the call to action that opens the sheet. On the
 * recovery lane (no Start reading) Current is a plain typed field instead.
 */
export default function MileageFields({
  lastServiceKm,
  lastServiceDate,
  nextServiceKm,
  currentKm,
  mileageRequired,
  onEnterMileage,
  editable,
}: MileageFieldsProps) {
  return (
    <div className="flex flex-col gap-3">
      {/* Subgrid rows (label · control · hint) keep both controls level even
          when "Last Servicing Mileage" wraps to two lines. */}
      <div className="grid grid-cols-2 grid-rows-[auto_auto_auto] gap-x-3">
        <Input
          className={CELL}
          label="Last Servicing Mileage"
          inputSize="lg"
          value={kmText(lastServiceKm)}
          readOnly
          placeholder="No service record"
          hint={lastServiceDate ?? undefined}
        />

        {editable ? (
          <Input
            className={CELL}
            label="Current Mileage"
            inputSize="lg"
            inputMode="numeric"
            autoComplete="off"
            value={editable.value}
            onChange={(e) => editable.onChange(e.target.value)}
            placeholder="Enter km"
            error={editable.error}
            hint="Odometer reading (km)"
          />
        ) : currentKm == null && mileageRequired ? (
          <div className={CELL}>
            <span className="label-th self-end">
              Current Mileage<span className="ml-1 text-[var(--color-danger)]">*</span>
            </span>
            <button
              type="button"
              onClick={onEnterMileage}
              className="interactive group flex h-11 items-center justify-between rounded-lg border-2 border-dashed border-[var(--color-primary)] bg-[var(--color-primary-50)] px-3.5 text-left text-sm font-semibold text-[var(--color-primary-dark)] active:scale-[0.98] motion-reduce:active:scale-100"
            >
              <span>Enter to start</span>
              <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">›</span>
            </button>
          </div>
        ) : (
          <Input
            className={CELL}
            label="Current Mileage"
            inputSize="lg"
            value={kmText(currentKm)}
            readOnly
            placeholder="Not recorded"
            hint={currentKm != null ? 'Captured at Start' : undefined}
          />
        )}
      </div>

      <ServiceGauge currentKm={currentKm} lastServiceKm={lastServiceKm} nextServiceKm={nextServiceKm} compact />
    </div>
  );
}
