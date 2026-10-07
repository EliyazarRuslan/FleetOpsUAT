'use client';

import { JOB_TYPE_LABEL, JOB_TYPES, type JobType } from '@/lib/limousineTrip';
import Select from '@/components/ui/Select';
import OptionPickerField from './OptionPickerField';

export interface JobTypeDraft {
  jobType: JobType | '';
  driverName: string;
  vehicleName: string;
  sourceName: string;
  vehicleType: string;
}

export const emptyJobType: JobTypeDraft = { jobType: '', driverName: '', vehicleName: '', sourceName: '', vehicleType: '' };

/** Job type is optional — the fields to send: only the chosen type's filled ones. */
export function jobTypePayload(d: JobTypeDraft): Record<string, string> {
  if (!d.jobType) return {};
  const filled = (v: string) => v.trim() || undefined;
  const fields = d.jobType === 'IN_HOUSE'
    ? { driverName: filled(d.driverName), vehicleName: filled(d.vehicleName) }
    : { sourceName: filled(d.sourceName) };
  return Object.fromEntries(Object.entries({ jobType: d.jobType, ...fields, vehicleType: filled(d.vehicleType) })
    .filter(([, v]) => v !== undefined)) as Record<string, string>;
}

interface JobTypeFieldsProps {
  value: JobTypeDraft;
  onChange: (patch: Partial<JobTypeDraft>) => void;
  /** Malaysia Disposal: Vehicle type limited to these. */
  malaysiaVehicleTypes?: readonly string[];
}

const SEGMENT = 'interactive inline-flex items-center px-4 text-sm font-semibold';
const segmentClass = (selected: boolean, i: number) =>
  `${SEGMENT} ${i > 0 ? 'border-l border-[var(--color-warm-border)]' : ''} ${selected ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'text-neutral-700 hover:bg-neutral-50'}`;

/** Job type: In house (Driver Name + Vehicle) XOR Outsource (Source); both carry a Vehicle type. */
export default function JobTypeFields({ value, onChange, malaysiaVehicleTypes }: JobTypeFieldsProps) {
  // Malaysia Disposal: a fixed choice instead of the free picker.
  const vehicleType = malaysiaVehicleTypes ? (
    <Select id="lj-vehicle-type-malaysia" label="Vehicle type" placeholder="Select vehicle type" options={malaysiaVehicleTypes.map((t) => ({ value: t, label: t }))}
      value={malaysiaVehicleTypes.find((t) => t.toLowerCase() === value.vehicleType.trim().toLowerCase()) ?? ''} onChange={(e) => onChange({ vehicleType: e.target.value })} />
  ) : <OptionPickerField kind="VEHICLE_TYPE" value={value.vehicleType} onChange={(v) => onChange({ vehicleType: v })} />;

  return (
    <section aria-labelledby="lj-job-type" className="sm:col-span-2 space-y-3 rounded-xl border-2 border-[var(--color-warm-border)] bg-white p-3">
      <div className="flex flex-col gap-1.5">
        <span id="lj-job-type" className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-[var(--color-charcoal)]">
          Job type
        </span>
        <span className="text-xs text-neutral-500">Optional — the job becomes Assigned once every field is filled.</span>
        <div role="radiogroup" aria-labelledby="lj-job-type" className="inline-flex h-9 w-fit overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
          {JOB_TYPES.map((opt, i) => (
            <button key={opt} type="button" role="radio" aria-checked={value.jobType === opt} onClick={() => onChange({ jobType: opt })} className={segmentClass(value.jobType === opt, i)}>
              {JOB_TYPE_LABEL[opt]}
            </button>
          ))}
        </div>
      </div>

      {value.jobType === 'IN_HOUSE' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <OptionPickerField kind="DRIVER" value={value.driverName} onChange={(v) => onChange({ driverName: v })} />
          <OptionPickerField kind="VEHICLE" value={value.vehicleName} onChange={(v) => onChange({ vehicleName: v })} />
          {vehicleType}
        </div>
      )}
      {value.jobType === 'OUTSOURCE' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <OptionPickerField kind="SOURCE" value={value.sourceName} onChange={(v) => onChange({ sourceName: v })} />
          {vehicleType}
        </div>
      )}
    </section>
  );
}
