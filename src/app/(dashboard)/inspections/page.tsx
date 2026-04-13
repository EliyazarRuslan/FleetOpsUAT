'use client';

import { useQuery } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';

interface Inspection {
  id: number;
  vehicle_assetnum: string;
  vehicle_regno: string;
  inspection_type: string;
  status: string;
  inspection_date: string;
  mileage_reading: number | null;
  fuel_level: string | null;
  exterior_condition: string | null;
  interior_condition: string | null;
  functionality_check: string | null;
  tire_condition: string | null;
  safety_equipment: string | null;
  overall_notes: string | null;
  customer_acknowledged: boolean;
  inspector_name: string | null;
}

function conditionBadge(val: string | null): React.ReactNode {
  if (!val) return <span className="text-neutral-300">—</span>;
  if (val === 'pass') {
    return (
      <span className="inline-flex items-center gap-1 text-emerald-600 font-medium" title="Pass">
        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
        Pass
      </span>
    );
  }
  if (val === 'fail') {
    return (
      <span className="inline-flex items-center gap-1 text-red-600 font-medium" title="Fail">
        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
        Fail
      </span>
    );
  }
  return <span className="text-neutral-500">{val}</span>;
}

function statusColor(status: string): string {
  if (status === 'submitted') return 'bg-emerald-100 text-emerald-700';
  if (status === 'in_progress') return 'bg-amber-100 text-amber-700';
  if (status === 'draft') return 'bg-neutral-100 text-neutral-600';
  return 'bg-sky-100 text-sky-700';
}

export default function InspectionsPage() {
  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: Inspection[] }>({
    queryKey: ['inspections'],
    queryFn: async () => {
      const res = await fetch('/api/inspections');
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json;
    },
    retry: 1,
  });

  const inspections = data?.data ?? [];

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader eyebrow="Inspections" title="Vehicle inspections" description={`${inspections.length} inspection records`} />

      <div className="card overflow-hidden p-0">
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
          </div>
        ) : isError ? (
          <EmptyState
            tone="error"
            title="Couldn't load inspections"
            description="The inspections service is unavailable."
            action={
              <button
                onClick={() => refetch()}
                className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-charcoal hover:bg-neutral-50"
              >
                Retry
              </button>
            }
          />
        ) : inspections.length === 0 ? (
          <EmptyState title="No inspections yet" description="Inspection records from GBCR Platform will appear here." />
        ) : (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100 bg-neutral-50/50">
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Vehicle</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Type</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Date</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Inspector</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Mileage</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Exterior</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Function</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Tyres</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {inspections.map((i) => (
                    <tr key={i.id} className="hover:bg-neutral-50/50 transition-colors">
                      <td className="px-4 py-3"><div className="font-semibold text-charcoal">{i.vehicle_regno || i.vehicle_assetnum}</div></td>
                      <td className="px-4 py-3"><span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">{i.inspection_type.replace(/_/g, ' ')}</span></td>
                      <td className="px-4 py-3 text-neutral-500 text-xs">{new Date(i.inspection_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                      <td className="px-4 py-3 text-neutral-600">{i.inspector_name ?? '—'}</td>
                      <td className="px-4 py-3 text-neutral-600">{i.mileage_reading?.toLocaleString() ?? '—'}</td>
                      <td className="px-4 py-3">{conditionBadge(i.exterior_condition)}</td>
                      <td className="px-4 py-3">{conditionBadge(i.functionality_check)}</td>
                      <td className="px-4 py-3">{conditionBadge(i.tire_condition)}</td>
                      <td className="px-4 py-3"><span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusColor(i.status)}`}>{i.status.replace(/_/g, ' ')}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="lg:hidden divide-y divide-neutral-100">
              {inspections.map((i) => (
                <div key={i.id} className="px-4 py-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-charcoal">{i.vehicle_regno || i.vehicle_assetnum}</p>
                      <p className="text-xs text-neutral-500 truncate">{i.inspector_name ?? '—'}</p>
                    </div>
                    <span className={`shrink-0 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusColor(i.status)}`}>
                      {i.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">
                      {i.inspection_type.replace(/_/g, ' ')}
                    </span>
                    <span>{new Date(i.inspection_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}</span>
                    {i.mileage_reading && <span>{i.mileage_reading.toLocaleString()} km</span>}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    <span className="text-neutral-400">Ext:</span> {conditionBadge(i.exterior_condition)}
                    <span className="text-neutral-400">Fn:</span> {conditionBadge(i.functionality_check)}
                    <span className="text-neutral-400">Tyre:</span> {conditionBadge(i.tire_condition)}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
