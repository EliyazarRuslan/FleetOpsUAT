'use client';

import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { VEHICLE_FIELDS, agreementFields, hasVehicleInfo, type AgreementField } from './agreementFields';
import { groupAgreements, type AgreementGroup } from './agreementGroups';
import { dateOrDash } from './format';
import type { Agreement } from './types';

function FieldGrid({ fields, agreement, className }: { fields: AgreementField[]; agreement: Agreement; className: string }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-2 text-xs', className)}>
      {fields.map((f) => (
        <div key={f.label}>
          <dt className="text-neutral-500">{f.label}</dt>
          <dd className={cn('mt-0.5 text-charcoal', f.strong && 'font-semibold', f.numeric && 'tabular-nums')}>{f.value(agreement)}</dd>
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

function AgreementCard({ group }: { group: AgreementGroup }) {
  const a = group.terms;
  return (
    <section className="overflow-hidden rounded-lg border border-neutral-200" aria-label={`Agreement ${group.agreement}`}>
      <header className="flex items-center justify-between gap-3 border-b border-neutral-200 bg-neutral-50 px-4 py-2">
        <h5 className="text-xs font-semibold tabular-nums text-charcoal">{group.agreement}</h5>
        <div className="flex items-center gap-3 text-xs text-neutral-500">
          <span className="whitespace-nowrap">{dateOrDash(a.startDate)} to {dateOrDash(a.endDate)}</span>
          {a.billCycle && <span className="whitespace-nowrap rounded bg-neutral-100 px-1.5 py-0.5 text-xs font-medium text-neutral-700">{a.billCycle}</span>}
        </div>
      </header>
      <div className="space-y-3 px-4 py-3">
        <VehicleInfo vehicles={group.vehicles} />
        <FieldGrid fields={agreementFields(a)} agreement={a} className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" />
      </div>
    </section>
  );
}

export default function AgreementDetail({ code }: { code: string }) {
  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: Agreement[] }>({
    queryKey: ['customer-agreements', code],
    queryFn: async () => {
      const res = await fetch(`/api/customers/${code}/agreements`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  // One card per agreement: the raw rows repeat each agreement once per vehicle plus a header line.
  const groups = groupAgreements(data?.data ?? []);

  if (isError) {
    return (
      <EmptyState
        compact
        bare
        tone="error"
        title="Couldn't load agreements"
        description="The agreements service returned an error. Try again in a moment."
        action={<Button variant="secondary" size="compact" onClick={() => refetch()}>Retry</Button>}
      />
    );
  }

  if (isLoading && !data) return <div className="flex justify-center py-4"><Spinner size="sm" /></div>;

  if (groups.length === 0) return <EmptyState compact bare title="No agreement details available" />;

  return (
    <div className="max-h-96 space-y-3 overflow-y-auto">
      {groups.map((g) => <AgreementCard key={g.agreement} group={g} />)}
    </div>
  );
}
