'use client';

import { maskKey, type DraftForm, type NricMasks } from '@/lib/accidents/mobile/draft';
import { newPersonId } from '@/lib/accidents/mobile/format';
import { AddButton, ChoiceField, NricField, PersonCard, TextField, YesNoField } from './Fields';
import type { StepProps } from './stepProps';

type Passenger = NonNullable<NonNullable<DraftForm['conditions']>['passengers']>[number];
type Injured = NonNullable<NonNullable<DraftForm['parties']>['injured']>[number];
type ThirdParty = NonNullable<NonNullable<DraftForm['parties']>['thirdParties']>[number];

const GENDERS = [{ value: 'MALE', label: 'M' }, { value: 'FEMALE', label: 'F' }] as const;
const MAX = 20;

interface ListProps<P extends { id: string }> {
  people: P[];
  onChange: (next: P[]) => void;
  masks: NricMasks;
  errorAt: StepProps['errorAt'];
  disabled: boolean;
  /** Path prefix for field errors, e.g. `parties.thirdParties`. */
  path: string;
}

function replace<P extends { id: string }>(list: P[], id: string, patch: Partial<P>): P[] {
  return list.map((p) => (p.id === id ? { ...p, ...patch } : p));
}

export function PassengerCards({ people, onChange, masks, errorAt, disabled, path }: ListProps<Passenger>) {
  return (
    <div className="flex flex-col gap-3">
      {people.map((p, i) => (
        <PersonCard key={p.id} title={`Passenger ${i + 1}`} onRemove={disabled ? undefined : () => onChange(people.filter((x) => x.id !== p.id))} removeLabel={`Remove passenger ${i + 1}`}>
          <TextField label="Name" value={p.name} onChange={(name) => onChange(replace(people, p.id, { name }))} required error={errorAt(`${path}.${i}.name`)} disabled={disabled} />
          <ChoiceField label="Gender" options={GENDERS} value={p.gender} onChange={(gender) => onChange(replace(people, p.id, { gender }))} disabled={disabled} />
          <NricField label="NRIC / FIN" value={p.nric} mask={masks[maskKey('passengers', p.id)]} onChange={(nric) => onChange(replace(people, p.id, { nric }))} error={errorAt(`${path}.${i}.nric`)} disabled={disabled} />
          <TextField label="Contact number" type="tel" inputMode="tel" value={p.contact} onChange={(contact) => onChange(replace(people, p.id, { contact }))} error={errorAt(`${path}.${i}.contact`)} disabled={disabled} />
        </PersonCard>
      ))}
      <AddButton label="Add passenger" disabled={disabled || people.length >= MAX} onClick={() => onChange([...people, { id: newPersonId('p', people) }])} />
    </div>
  );
}

export function InjuredCards({ people, onChange, masks, errorAt, disabled, path }: ListProps<Injured>) {
  return (
    <div className="flex flex-col gap-3">
      {people.map((p, i) => (
        <PersonCard key={p.id} title={`Injured person ${i + 1}`} onRemove={disabled ? undefined : () => onChange(people.filter((x) => x.id !== p.id))} removeLabel={`Remove injured person ${i + 1}`}>
          <TextField label="Name" value={p.name} onChange={(name) => onChange(replace(people, p.id, { name }))} required error={errorAt(`${path}.${i}.name`)} disabled={disabled} />
          <NricField label="NRIC / FIN" value={p.nric} mask={masks[maskKey('injured', p.id)]} onChange={(nric) => onChange(replace(people, p.id, { nric }))} error={errorAt(`${path}.${i}.nric`)} disabled={disabled} />
          <TextField label="Injury sustained" value={p.injury} onChange={(injury) => onChange(replace(people, p.id, { injury }))} disabled={disabled} />
          <TextField label="Injured in which vehicle?" value={p.vehicle} onChange={(vehicle) => onChange(replace(people, p.id, { vehicle: vehicle.toUpperCase() }))} hint="Vehicle number" disabled={disabled} />
          <YesNoField label="Sent to hospital by ambulance?" value={p.ambulance} onChange={(ambulance) => onChange(replace(people, p.id, { ambulance }))} disabled={disabled} />
          <TextField label="Hospital" value={p.hospital} onChange={(hospital) => onChange(replace(people, p.id, { hospital }))} disabled={disabled} />
          <TextField label="Contact number" type="tel" inputMode="tel" value={p.contact} onChange={(contact) => onChange(replace(people, p.id, { contact }))} error={errorAt(`${path}.${i}.contact`)} disabled={disabled} />
        </PersonCard>
      ))}
      <AddButton label="Add injured person" disabled={disabled || people.length >= MAX} onClick={() => onChange([...people, { id: newPersonId('i', people) }])} />
    </div>
  );
}

export function ThirdPartyCards({ people, onChange, masks, errorAt, disabled, path }: ListProps<ThirdParty>) {
  return (
    <div className="flex flex-col gap-3">
      {people.map((p, i) => (
        <PersonCard key={p.id} title={`Third party ${i + 1}`} onRemove={disabled ? undefined : () => onChange(people.filter((x) => x.id !== p.id))} removeLabel={`Remove third party ${i + 1}`}>
          <TextField label="Vehicle number" value={p.plate} onChange={(plate) => onChange(replace(people, p.id, { plate: plate.toUpperCase() }))} required error={errorAt(`${path}.${i}.plate`)} disabled={disabled} />
          <TextField label="Vehicle make / model" value={p.vehicleMakeModel} onChange={(vehicleMakeModel) => onChange(replace(people, p.id, { vehicleMakeModel }))} disabled={disabled} />
          <TextField label="Name of driver" value={p.driverName} onChange={(driverName) => onChange(replace(people, p.id, { driverName }))} required error={errorAt(`${path}.${i}.driverName`)} disabled={disabled} />
          <NricField label="NRIC / FIN of driver" value={p.driverNric} mask={masks[maskKey('thirdParties', p.id)]} onChange={(driverNric) => onChange(replace(people, p.id, { driverNric }))} error={errorAt(`${path}.${i}.driverNric`)} disabled={disabled} />
          <TextField label="Address of driver" value={p.address} onChange={(address) => onChange(replace(people, p.id, { address }))} disabled={disabled} />
          <TextField label="Contact number" type="tel" inputMode="tel" value={p.contact} onChange={(contact) => onChange(replace(people, p.id, { contact }))} error={errorAt(`${path}.${i}.contact`)} disabled={disabled} />
          <TextField label="Insurance company" value={p.insurer} onChange={(insurer) => onChange(replace(people, p.id, { insurer }))} disabled={disabled} />
          <TextField label="Other info" value={p.other} onChange={(other) => onChange(replace(people, p.id, { other }))} disabled={disabled} />
        </PersonCard>
      ))}
      <AddButton label="Add third party" disabled={disabled || people.length >= 10} onClick={() => onChange([...people, { id: newPersonId('t', people) }])} />
    </div>
  );
}
