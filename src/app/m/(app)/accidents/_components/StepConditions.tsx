'use client';

import type { DraftForm } from '@/lib/accidents/mobile/draft';
import { ChoiceField, TextField, YesNoField } from './Fields';
import { PassengerCards } from './PeopleCards';
import { patchSection, type StepProps } from './stepProps';

type Conditions = NonNullable<DraftForm['conditions']>;

const WEATHER = [
  { value: 'CLEAR', label: 'Clear' }, { value: 'CLOUDY', label: 'Cloudy' }, { value: 'RAINY', label: 'Raining' },
  { value: 'HEAVY_RAIN', label: 'Heavy rain' }, { value: 'OTHER', label: 'Others' },
] as const;
const ROAD = [
  { value: 'DRY', label: 'Dry' }, { value: 'WET', label: 'Wet' }, { value: 'OILY', label: 'Oily' },
  { value: 'GRAVEL', label: 'Gravel' }, { value: 'OTHER', label: 'Others' },
] as const;

type Put = (patch: Partial<Conditions>) => void;
interface PartProps { c: Conditions; put: Put; errorAt: StepProps['errorAt']; disabled: boolean }

function Surroundings({ c, put, errorAt, disabled }: PartProps) {
  return (
    <>
      <ChoiceField label="Weather conditions" options={WEATHER} value={c.weather} onChange={(weather) => put({ weather })} required error={errorAt('conditions.weather')} disabled={disabled} />
      {c.weather === 'OTHER' && <TextField label="Describe the weather" value={c.weatherOther} onChange={(weatherOther) => put({ weatherOther })} required error={errorAt('conditions.weatherOther')} disabled={disabled} />}
      <ChoiceField label="Road surface" options={ROAD} value={c.roadSurface} onChange={(roadSurface) => put({ roadSurface })} required error={errorAt('conditions.roadSurface')} disabled={disabled} />
      {c.roadSurface === 'OTHER' && <TextField label="Describe the road surface" value={c.roadSurfaceOther} onChange={(roadSurfaceOther) => put({ roadSurfaceOther })} required error={errorAt('conditions.roadSurfaceOther')} disabled={disabled} />}
    </>
  );
}

function Injury({ c, put, errorAt, disabled }: PartProps) {
  return (
    <>
      <YesNoField label="Any injury?" value={c.injury} onChange={(injury) => put({ injury, ...(injury ? {} : { ambulanceCalled: undefined }) })} required error={errorAt('conditions.injury')} disabled={disabled} />
      {c.injury && <YesNoField label="Injured conveyed by ambulance?" value={c.ambulanceCalled} onChange={(ambulanceCalled) => put({ ambulanceCalled })} required error={errorAt('conditions.ambulanceCalled')} disabled={disabled} />}
      <YesNoField label="Any foreign vehicle involved?" value={c.foreignVehicle} onChange={(foreignVehicle) => put({ foreignVehicle })} required error={errorAt('conditions.foreignVehicle')} disabled={disabled} />
      {c.foreignVehicle && <TextField label="Foreign vehicle number" value={c.foreignVehiclePlate} onChange={(v) => put({ foreignVehiclePlate: v.toUpperCase() })} required error={errorAt('conditions.foreignVehiclePlate')} disabled={disabled} />}
      <YesNoField label="Is the accident captured by video?" value={c.videoAvailable} onChange={(videoAvailable) => put({ videoAvailable })} required error={errorAt('conditions.videoAvailable')} disabled={disabled} />
      {c.videoAvailable && <TextField label="Video link" type="url" inputMode="url" value={c.videoLink} onChange={(videoLink) => put({ videoLink })} required hint="https:// link to the clip" error={errorAt('conditions.videoLink')} disabled={disabled} />}
    </>
  );
}

function Police({ c, put, errorAt, disabled }: PartProps) {
  return (
    <>
      <YesNoField label="Reported to the police?" value={c.policeReport} onChange={(policeReport) => put({ policeReport })} required error={errorAt('conditions.policeReport')} disabled={disabled} />
      {c.policeReport && <TextField label="At which police station?" value={c.policeStation} onChange={(policeStation) => put({ policeStation })} required hint="Attach the police report under Photos" error={errorAt('conditions.policeStation')} disabled={disabled} />}
      {c.policeReport && <TextField label="Police report no." value={c.policeReportNo} onChange={(policeReportNo) => put({ policeReportNo })} disabled={disabled} />}
      <YesNoField label="Was notice of intended prosecution given?" value={c.noticeOfIntendedProsecution} onChange={(v) => put({ noticeOfIntendedProsecution: v })} required error={errorAt('conditions.noticeOfIntendedProsecution')} disabled={disabled} />
      <YesNoField
        label="Approached by unknown person(s) offering accident claims help?"
        value={c.approachedByTouts}
        onChange={(approachedByTouts) => put({ approachedByTouts })}
        required
        error={errorAt('conditions.approachedByTouts')}
        disabled={disabled}
      />
    </>
  );
}

/** Step 3 — conditions and "other information", with the passengers in the car. */
export default function StepConditions({ form, masks, set, errorAt, disabled }: StepProps) {
  const c: Conditions = form.conditions ?? {};
  const put: Put = (patch) => patchSection(form, set, 'conditions', patch);
  return (
    <div className="flex flex-col gap-4">
      <Surroundings c={c} put={put} errorAt={errorAt} disabled={disabled} />
      <Injury c={c} put={put} errorAt={errorAt} disabled={disabled} />
      <Police c={c} put={put} errorAt={errorAt} disabled={disabled} />
      <TextField
        label="No. of vehicles involved in accident"
        type="number"
        inputMode="numeric"
        value={c.vehiclesInvolved === undefined ? '' : String(c.vehiclesInvolved)}
        onChange={(v) => put({ vehiclesInvolved: v === '' ? undefined : Math.max(1, Math.min(20, Math.trunc(Number(v)) || 1)) })}
        required
        hint="Including this vehicle"
        error={errorAt('conditions.vehiclesInvolved')}
        disabled={disabled}
      />
      <h3 className="m-0 mt-2 text-mobile-body font-semibold text-charcoal">Passengers in the car (excluding the driver)</h3>
      <PassengerCards people={c.passengers ?? []} onChange={(passengers) => put({ passengers })} masks={masks} errorAt={errorAt} disabled={disabled} path="conditions.passengers" />
    </div>
  );
}
