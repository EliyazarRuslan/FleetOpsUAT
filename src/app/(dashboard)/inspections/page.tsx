'use client';

import { useQuery } from '@tanstack/react-query';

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
  if (val === 'pass') return <span className="text-emerald-600 font-medium">Pass</span>;
  if (val === 'fail') return <span className="text-red-600 font-medium">Fail</span>;
  return <span className="text-neutral-500">{val}</span>;
}

function statusColor(status: string): string {
  if (status === 'submitted') return 'bg-emerald-100 text-emerald-700';
  if (status === 'in_progress') return 'bg-amber-100 text-amber-700';
  if (status === 'draft') return 'bg-neutral-100 text-neutral-600';
  return 'bg-sky-100 text-sky-700';
}

export default function InspectionsPage() {
  const { data, isLoading } = useQuery<{ success: boolean; data: Inspection[] }>({
    queryKey: ['inspections'],
    queryFn: async () => {
      const res = await fetch('/api/inspections');
      return res.json();
    },
  });

  const inspections = data?.data ?? [];

  return (
    <div className="space-y-5 animate-fade-in">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">Inspections</p>
        <h1 className="mt-1 text-2xl font-semibold text-charcoal">Vehicle inspections</h1>
        <p className="mt-1 text-sm text-neutral-500">{inspections.length} inspection records</p>
      </div>

      <div className="card overflow-hidden p-0">
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
          </div>
        ) : inspections.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-neutral-400">No inspections found</div>
        ) : (
          <div className="overflow-x-auto">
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
                    <td className="px-4 py-3">
                      <div className="font-semibold text-charcoal">{i.vehicle_regno || i.vehicle_assetnum}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                        {i.inspection_type.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-neutral-500 text-xs">
                      {new Date(i.inspection_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </td>
                    <td className="px-4 py-3 text-neutral-600">{i.inspector_name ?? '—'}</td>
                    <td className="px-4 py-3 text-neutral-600">{i.mileage_reading?.toLocaleString() ?? '—'}</td>
                    <td className="px-4 py-3">{conditionBadge(i.exterior_condition)}</td>
                    <td className="px-4 py-3">{conditionBadge(i.functionality_check)}</td>
                    <td className="px-4 py-3">{conditionBadge(i.tire_condition)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusColor(i.status)}`}>
                        {i.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
