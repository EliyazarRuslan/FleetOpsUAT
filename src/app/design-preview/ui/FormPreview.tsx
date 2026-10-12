'use client';

import { useState } from 'react';
import QueryProvider from '@/components/providers/QueryProvider';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Combobox from '@/components/ui/form/Combobox';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { DateField, DateTimeField } from '@/components/ui/form/DateField';
import { useMissingFields } from '@/components/ui/form/missingFields';
import VehicleSection from '@/app/(dashboard)/command-center/_components/create-job/VehicleSection';
import JobDetailsSection from '@/app/(dashboard)/command-center/_components/create-job/JobDetailsSection';

const REPAIR = [
  { value: 'SERVICING', label: 'Servicing', count: 12 },
  { value: 'ACCIDENT_REPAIR', label: 'Accident repair — panel, paint and windscreen', count: 4 },
];

function FieldsDemo() {
  const [plate, setPlate] = useState('');
  const [workshop, setWorkshop] = useState('');
  const [scope, setScope] = useState('');
  const [repair, setRepair] = useState('');
  const [date, setDate] = useState('');
  const [when, setWhen] = useState('');
  const missing = useMissingFields([
    { label: 'Vehicle plate', value: plate },
    { label: 'Workshop', value: workshop },
  ]);
  return (
    <section className="card space-y-4 p-6" aria-labelledby="form-fields-h">
      <h2 id="form-fields-h" className="text-lg font-semibold text-charcoal">Form fields</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <LookupCombobox kind="plate" id="pv-plate" label="Vehicle plate" required allowFreeText value={plate} onChange={setPlate} placeholder="Search plate" />
        <LookupCombobox kind="workshop" id="pv-ws" label="Workshop" required value={workshop} onChange={setWorkshop} placeholder="Search workshop" />
        <Combobox id="pv-scope" label="Job scope" noun="job scopes" options={[{ value: 'Wash', label: 'Wash' }, { value: 'Polish', label: 'Polish' }]} value={scope} onChange={setScope} />
        <Select id="pv-repair" label="Repair type" placeholder="Select repair type" options={REPAIR} value={repair} onChange={(e) => setRepair(e.target.value)} className="w-40" />
        <Input id="pv-km" label="Mileage in" unit="km" type="number" placeholder="e.g. 50000" />
        <Select aria-label="Hidden filter" hideWhenFewerThan={2} options={[{ value: '', label: 'All CCEs' }, { value: 'a', label: 'Alice' }]} value="" />
        <DateField id="pv-date" label="Date in workshop" value={date} onChange={setDate} />
        <DateTimeField id="pv-when" label="Date and time of accident" value={when} onChange={setWhen} />
      </div>
      <div className="flex items-center justify-end gap-2">
        <SubmitHint id="pv-missing" missing={missing} className="mr-auto" />
        <Button disabled={missing.length > 0} aria-describedby="pv-missing">Check in</Button>
      </div>
    </section>
  );
}

function JobSectionsDemo() {
  const [form, setForm] = useState<Record<string, string>>({ jobTime: '' });
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const [pairs, setPairs] = useState([{ workshop: '', scope: '' }]);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-4">
        <p className="label-th">Add job</p>
        <VehicleSection form={form} set={set} />
        <JobDetailsSection form={form} set={set} workshops={['DPS Pandan', 'Kah Motor']} jobTypes={['Wash', 'Polish']} scopePairs={pairs} setScopePairs={setPairs} />
      </div>
      <div className="space-y-4">
        <p className="label-th">Edit job</p>
        <VehicleSection form={{ ...form, replacementDecision: 'NONE' }} set={set} mode="edit" idPrefix="ej" />
        <JobDetailsSection form={form} set={set} mode="edit" idPrefix="ej" />
      </div>
    </div>
  );
}

/** Dev sandbox for the Phase 7 form primitives (fields, lookups, dates, submit hint, shared job sections). */
export default function FormPreview() {
  return (
    <QueryProvider>
      <div className="space-y-6">
        <FieldsDemo />
        <JobSectionsDemo />
      </div>
    </QueryProvider>
  );
}
