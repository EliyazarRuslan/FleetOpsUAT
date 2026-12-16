'use client';

import { useState, type ComponentProps } from 'react';
import Combobox from './Combobox';
import {
  useCceOptions,
  useCustomerOptions,
  useJobTypeOptions,
  usePlateOptions,
  useSalespersonOptions,
  useVehicleTypeOptions,
  useWorkshopOptions,
  type LookupResult,
} from './lookups';

export type LookupKind = 'plate' | 'customer' | 'workshop' | 'cce' | 'salesperson' | 'vehicleType' | 'jobType' | 'recoveryJobType';

type BaseProps = Omit<ComponentProps<typeof Combobox>, 'options' | 'noun' | 'loading' | 'loadError' | 'prompt' | 'onQueryChange'> & {
  noun?: string;
};

interface LookupComboboxProps extends BaseProps {
  kind: LookupKind;
}

/** Singular nouns for "Pick a plate from the list". */
const PICK_NOUNS: Record<LookupKind, string> = {
  plate: 'plate',
  customer: 'customer',
  workshop: 'workshop',
  cce: 'CCE',
  salesperson: 'salesperson',
  vehicleType: 'vehicle type',
  jobType: 'job type',
  recoveryJobType: 'job type',
};

const NOUNS: Record<LookupKind, string> = {
  plate: 'plates',
  customer: 'customers',
  workshop: 'workshops',
  cce: 'CCEs',
  salesperson: 'salespeople',
  vehicleType: 'vehicle types',
  jobType: 'job types',
  recoveryJobType: 'job types',
};

function Bound({ lookup, setQuery, noun, ...rest }: BaseProps & { lookup: LookupResult; setQuery?: (q: string) => void; noun: string }) {
  return <Combobox {...rest} {...lookup} noun={noun} onQueryChange={setQuery} />;
}

function PlateLookup(p: BaseProps & { noun: string }) {
  const [q, setQ] = useState('');
  // polish-allow:uppercase Enable normalisation for plates only.
  return <Bound {...p} uppercase lookup={usePlateOptions(q)} setQuery={setQ} />;
}
function CustomerLookup(p: BaseProps & { noun: string }) {
  const [q, setQ] = useState('');
  return <Bound {...p} lookup={useCustomerOptions(q)} setQuery={setQ} />;
}
function WorkshopLookup(p: BaseProps & { noun: string }) {
  return <Bound {...p} lookup={useWorkshopOptions()} />;
}
function CceLookup(p: BaseProps & { noun: string }) {
  return <Bound {...p} lookup={useCceOptions()} />;
}
function SalespersonLookup(p: BaseProps & { noun: string }) {
  return <Bound {...p} lookup={useSalespersonOptions()} />;
}
function VehicleTypeLookup(p: BaseProps & { noun: string }) {
  return <Bound {...p} lookup={useVehicleTypeOptions()} />;
}
function JobTypeLookup(p: BaseProps & { noun: string }) {
  return <Bound {...p} lookup={useJobTypeOptions('DETAILING')} />;
}
function RecoveryJobTypeLookup(p: BaseProps & { noun: string }) {
  return <Bound {...p} lookup={useJobTypeOptions('RECOVERY')} />;
}

const BY_KIND = {
  plate: PlateLookup,
  customer: CustomerLookup,
  workshop: WorkshopLookup,
  cce: CceLookup,
  salesperson: SalespersonLookup,
  vehicleType: VehicleTypeLookup,
  jobType: JobTypeLookup,
  recoveryJobType: RecoveryJobTypeLookup,
} as const;

/**
 * A `Combobox` wired to one master list — the drop-in for plate, customer,
 * workshop, CCE, salesperson, vehicle type and job type fields. Use the bare
 * `Combobox` + a `use*Options` hook when you need the options yourself.
 */
export default function LookupCombobox({ kind, noun, pickNoun, ...rest }: LookupComboboxProps) {
  const Preset = BY_KIND[kind];
  return <Preset {...rest} noun={noun ?? NOUNS[kind]} pickNoun={pickNoun ?? PICK_NOUNS[kind]} />;
}
