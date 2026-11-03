'use client';

import type { DraftForm } from '@/lib/accidents/mobile/draft';
import { ChoiceField, NricField, TextField, YesNoField } from './Fields';
import { patchSection, type StepProps } from './stepProps';

type Driver = NonNullable<DraftForm['driver']>;

const GENDERS = [{ value: 'MALE', label: 'Male' }, { value: 'FEMALE', label: 'Female' }] as const;
const OCCUPATIONS = [{ value: 'INDOOR', label: 'Indoor' }, { value: 'OUTDOOR', label: 'Outdoor' }] as const;

function OtherVehicle({ d, put, errorAt, disabled }: { d: Driver; put: (p: Partial<Driver>) => void; errorAt: StepProps['errorAt']; disabled: boolean }) {
  const other = d.otherVehicle ?? {};
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <TextField
        label="Other vehicle no."
        value={other.plate}
        onChange={(plate) => put({ otherVehicle: { ...other, plate: plate.toUpperCase() } })}
        required
        error={errorAt('driver.otherVehicle') ?? errorAt('driver.otherVehicle.plate')}
        disabled={disabled}
      />
      <TextField label="Its insurance company" value={other.insurer} onChange={(insurer) => put({ otherVehicle: { ...other, insurer } })} disabled={disabled} />
    </div>
  );
}

/** Step 2 — the actual driver, as on the paper form's "Information of driver". */
export default function StepDriver({ form, masks, set, errorAt, disabled }: StepProps) {
  const d: Driver = form.driver ?? {};
  const put = (patch: Partial<Driver>) => patchSection(form, set, 'driver', patch);
  const occupation = d.occupation ?? {};
  return (
    <div className="flex flex-col gap-4">
      <TextField label="Name of driver" value={d.name} onChange={(name) => put({ name })} autoComplete="off" required error={errorAt('driver.name')} disabled={disabled} />
      <NricField label="NRIC / FIN of driver" value={d.nric} mask={masks.driver} onChange={(nric) => put({ nric })} required error={errorAt('driver.nric')} disabled={disabled} />
      <TextField label="Date of birth" type="date" value={d.dob} onChange={(dob) => put({ dob })} required error={errorAt('driver.dob')} disabled={disabled} />
      <ChoiceField label="Gender" options={GENDERS} value={d.gender} onChange={(gender) => put({ gender })} required error={errorAt('driver.gender')} disabled={disabled} />
      <ChoiceField
        label="Occupation"
        options={OCCUPATIONS}
        value={occupation.kind}
        onChange={(kind) => put({ occupation: { ...occupation, kind } })}
        required
        error={errorAt('driver.occupation') ?? errorAt('driver.occupation.kind')}
        disabled={disabled}
      />
      <TextField label="Job title" value={occupation.title} onChange={(title) => put({ occupation: { ...occupation, title } })} required error={errorAt('driver.occupation.title')} disabled={disabled} />
      <TextField label="Date of driving pass" type="date" value={d.licenceDate} onChange={(licenceDate) => put({ licenceDate })} required error={errorAt('driver.licenceDate')} disabled={disabled} />
      <TextField label="Mobile number" type="tel" inputMode="tel" value={d.mobile} onChange={(mobile) => put({ mobile })} required error={errorAt('driver.mobile')} disabled={disabled} />
      <TextField label="Office number" type="tel" inputMode="tel" value={d.officePhone} onChange={(officePhone) => put({ officePhone })} error={errorAt('driver.officePhone')} disabled={disabled} />
      <TextField label="Address" value={d.address} onChange={(address) => put({ address })} required error={errorAt('driver.address')} disabled={disabled} />
      <TextField label="Email address" type="email" inputMode="email" value={d.email} onChange={(email) => put({ email })} error={errorAt('driver.email')} disabled={disabled} />
      <TextField
        label="Relationship of driver with insured"
        value={d.relationshipToInsured}
        onChange={(relationshipToInsured) => put({ relationshipToInsured })}
        required
        hint="e.g. Hirer, employee of the hirer"
        error={errorAt('driver.relationshipToInsured')}
        disabled={disabled}
      />
      <YesNoField
        label="Do you own other vehicle?"
        value={d.ownsOtherVehicle}
        onChange={(ownsOtherVehicle) => put({ ownsOtherVehicle, ...(ownsOtherVehicle ? {} : { otherVehicle: undefined }) })}
        required
        error={errorAt('driver.ownsOtherVehicle')}
        disabled={disabled}
      />
      {d.ownsOtherVehicle && <OtherVehicle d={d} put={put} errorAt={errorAt} disabled={disabled} />}
    </div>
  );
}
