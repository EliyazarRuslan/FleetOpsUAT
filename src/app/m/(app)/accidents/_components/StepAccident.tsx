'use client';

import { useCapturePosition } from '@/lib/mobile/currentPosition';
import { fromSgtInput, toSgtInput } from '@/lib/accidents/mobile/format';
import { AreaField, ChoiceField, TextField } from './Fields';
import { patchSection, type StepProps } from './stepProps';

const COUNTRIES = [
  { value: 'Singapore', label: 'Singapore' },
  { value: 'Malaysia', label: 'Malaysia' },
  { value: 'Thailand', label: 'Thailand' },
] as const;

const MY_STATES = [
  { value: 'Johor', label: 'Johor' },
  { value: 'Pahang', label: 'Pahang' },
  { value: 'Kelantan', label: 'Kelantan' },
  { value: 'Others', label: 'Others' },
] as const;

interface StepAccidentProps extends StepProps {
  vehicleNo: string | null;
}

function GpsButton({ onFix, disabled }: { onFix: (gps: { lat: number; lng: number; accuracyM?: number }) => void; disabled: boolean }) {
  const { capture, last, pending } = useCapturePosition();
  const status = last?.status === 'DENIED' ? 'Location is blocked for this site.' : last && last.lat === undefined ? 'No GPS fix — type the location.' : '';
  async function locate() {
    const fix = await capture();
    if (fix.lat !== undefined && fix.lng !== undefined) onFix({ lat: fix.lat, lng: fix.lng, ...(fix.accuracyM !== undefined ? { accuracyM: Math.round(fix.accuracyM) } : {}) });
  }
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => void locate()}
        disabled={disabled || pending}
        className="interactive min-h-11 rounded-md border border-[var(--color-warm-border)] bg-white px-4 text-mobile-support font-semibold text-charcoal disabled:opacity-50"
      >
        {pending ? 'Finding you…' : 'Use my location'}
      </button>
      {status && <p role="status" className="text-mobile-support text-neutral-600">{status}</p>}
    </div>
  );
}

/** Step 1 — when and where it happened, and which vehicle. */
export default function StepAccident({ form, set, errorAt, disabled, vehicleNo }: StepAccidentProps) {
  const a = form.accident ?? {};
  const put = (patch: Partial<NonNullable<typeof form.accident>>) => patchSection(form, set, 'accident', patch);
  const malaysia = a.country === 'Malaysia';
  return (
    <div className="flex flex-col gap-4">
      <div className="card flex items-center justify-between gap-3 p-4">
        <span className="text-mobile-label font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-600">Vehicle number</span>
        <span className="text-mobile-body font-semibold text-charcoal">{vehicleNo ?? a.vehicleNo ?? 'From the job'}</span>
      </div>
      <TextField
        label="Date and time of accident"
        type="datetime-local"
        value={toSgtInput(a.occurredAt)}
        onChange={(v) => put({ occurredAt: fromSgtInput(v) || undefined })}
        required
        hint="Singapore time"
        error={errorAt('accident.occurredAt')}
        disabled={disabled}
      />
      <ChoiceField
        label="Country of loss"
        options={COUNTRIES}
        value={a.country as (typeof COUNTRIES)[number]['value'] | undefined}
        onChange={(country) => put({ country, state: country === 'Malaysia' ? a.state : '' })}
        required
        error={errorAt('accident.country')}
        disabled={disabled}
      />
      {malaysia && (
        <ChoiceField
          label="State"
          options={MY_STATES}
          value={MY_STATES.some((s) => s.value === a.state) ? (a.state as (typeof MY_STATES)[number]['value']) : a.state ? 'Others' : undefined}
          onChange={(state) => put({ state })}
          disabled={disabled}
        />
      )}
      {malaysia && a.state && !['Johor', 'Pahang', 'Kelantan'].includes(a.state) && (
        <TextField label="Other state" value={a.state === 'Others' ? '' : a.state} onChange={(state) => put({ state: state || 'Others' })} disabled={disabled} />
      )}
      <AreaField
        label="Accident location"
        rows={3}
        value={a.location}
        onChange={(location) => put({ location })}
        required
        hint={a.gps ? `GPS ${a.gps.lat.toFixed(5)}, ${a.gps.lng.toFixed(5)} saved` : 'Road, direction, nearest exit or landmark'}
        error={errorAt('accident.location')}
        disabled={disabled}
      />
      <GpsButton onFix={(gps) => put({ gps })} disabled={disabled} />
    </div>
  );
}
