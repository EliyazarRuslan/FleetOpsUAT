import { displayPerson } from '@/lib/format/person';
import { dateOrDash } from './format';
import type { Customer } from './types';

const INFO_FIELDS: { label: string; value: (c: Customer) => string; numeric?: boolean }[] = [
  { label: 'Code', value: (c) => c.code, numeric: true },
  { label: 'Name', value: (c) => c.name || '—' },
  { label: 'Address', value: (c) => c.address || '—' },
  { label: 'Phone', value: (c) => c.phone || '—', numeric: true },
  { label: 'Email', value: (c) => c.email || '—' },
  { label: 'Salesperson', value: (c) => displayPerson(c.salesman) },
  { label: 'First contract', value: (c) => dateOrDash(c.earliestStart) },
  { label: 'Latest end', value: (c) => dateOrDash(c.latestEnd) },
];

/** Customer contact + contract summary shown in the expanded row. */
export default function CustomerInfo({ customer, className }: { customer: Customer; className?: string }) {
  return (
    <dl className={className ?? 'space-y-2 text-xs'}>
      {INFO_FIELDS.map((f) => (
        <div key={f.label}>
          <dt className="text-neutral-500">{f.label}</dt>
          <dd className={`mt-0.5 break-words text-neutral-700 ${f.numeric ? 'tabular-nums' : ''}`}>{f.value(customer)}</dd>
        </div>
      ))}
    </dl>
  );
}
