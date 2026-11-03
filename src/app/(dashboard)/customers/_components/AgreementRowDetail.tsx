import { cn } from '@/lib/utils';
import { VEHICLE_FIELDS, agreementFields, hasVehicleInfo, type AgreementField } from './agreementFields';
import type { AgreementGroup } from './agreementGroups';
import type { Agreement } from './types';

function FieldGrid({ fields, agreement, className }: { fields: AgreementField[]; agreement: Agreement; className: string }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-2 text-xs', className)}>
      {fields.map((f) => (
        <div key={f.label}>
          <dt className="text-neutral-500">{f.label}</dt>
          <dd className={cn('mt-0.5 text-ink', f.strong && 'font-semibold', f.numeric && 'tabular-nums')}>{f.value(agreement)}</dd>
        </div>
      ))}
    </dl>
  );
}

function VehicleInfo({ vehicles }: { vehicles: Agreement[] }) {
  const shown = vehicles.filter(hasVehicleInfo);
  if (shown.length === 0) return null;
  return (
    <div className="rounded-md border border-neutral-200 bg-neutral-50/50 px-3 py-2">
      <p className="mb-1.5 text-xs font-semibold text-neutral-600">
        {shown.length === 1 ? 'Vehicle information' : `Vehicle information (${shown.length} vehicles)`}
      </p>
      <div className="divide-y divide-neutral-200">
        {shown.map((v) => (
          <FieldGrid
            key={`${v.assetNum ?? ''}|${v.assetRegistrationNo ?? ''}`}
            fields={VEHICLE_FIELDS}
            agreement={v}
            className="grid-cols-2 py-1.5 first:pt-0 last:pb-0 sm:grid-cols-3 2xl:grid-cols-6"
          />
        ))}
      </div>
    </div>
  );
}

/** Expanded agreement: every vehicle on it, then the full terms. */
export default function AgreementRowDetail({ group, colSpan }: { group: AgreementGroup; colSpan: number }) {
  const a = group.terms;
  return (
    <tr>
      <td colSpan={colSpan} className="bg-surface-raised p-0">
        <section className="space-y-3 border-y border-neutral-200 px-4 py-3" aria-label={`Agreement ${group.agreement} details`}>
          <VehicleInfo vehicles={group.vehicles} />
          <FieldGrid fields={agreementFields(a)} agreement={a} className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" />
        </section>
      </td>
    </tr>
  );
}
