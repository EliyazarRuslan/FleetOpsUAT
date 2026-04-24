'use client';

import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';

export default function LtaInspectionTab() {
  const { data, isLoading } = useQuery({
    queryKey: ['fleet-lta'],
    queryFn: async () => {
      const res = await fetch('/api/fleet/lta-inspections');
      return res.json();
    },
  });

  const items = data?.data ?? [];

  if (isLoading) return <div className="flex items-center justify-center py-16"><Spinner size="sm" /></div>;
  if (items.length === 0) return <div className="p-4"><EmptyState title="No LTA inspections" description="No vehicles with upcoming LTA inspections." /></div>;

  return (
    <>
      {/* Desktop table — gold list-page header band */}
      <div className="crm-list-table hidden md:block overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th className="px-3 py-3 text-left label-th">Vehicle</th>
              <th className="px-3 py-3 text-left label-th">Status</th>
              <th className="px-3 py-3 text-left label-th">Open Date</th>
              <th className="px-3 py-3 text-left label-th">Days Left</th>
              <th className="px-3 py-3 text-left label-th">SVC Days</th>
              <th className="px-3 py-3 text-left label-th">CCE</th>
              <th className="px-3 py-3 text-left label-th">Customer</th>
              <th className="px-3 py-3 text-left label-th">Remarks</th>
              <th className="px-3 py-3 text-left label-th">Model</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {items.map((item: Record<string, unknown>, i: number) => (
              <tr key={i} className="hover:bg-amber-50/30">
                <td className="px-3 py-2.5 font-bold text-charcoal">{String(item.vehicle ?? '')}</td>
                <td className="px-3 py-2.5">{String(item.status ?? '')}</td>
                <td className="px-3 py-2.5">{String(item.openDate ?? '')}</td>
                <td className="px-3 py-2.5">
                  <span className={`font-semibold ${Number(item.daysLeft) <= 7 ? 'text-red-600' : Number(item.daysLeft) <= 21 ? 'text-amber-600' : 'text-neutral-600'}`}>
                    {String(item.daysLeft ?? '')}d
                  </span>
                </td>
                <td className="px-3 py-2.5">{String(item.svcDays ?? '')}</td>
                <td className="px-3 py-2.5">{String(item.cce ?? '')}</td>
                <td className="px-3 py-2.5 max-w-[150px] truncate">{String(item.customer ?? '')}</td>
                <td className="px-3 py-2.5 max-w-[200px] truncate text-neutral-500">{String(item.remarks ?? '')}</td>
                <td className="px-3 py-2.5 max-w-[180px] truncate text-neutral-500">{String(item.model ?? '')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden divide-y divide-neutral-100">
        {items.map((item: Record<string, unknown>, i: number) => {
          const daysLeft = Number(item.daysLeft);
          return (
            <div key={i} className="px-4 py-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-charcoal text-sm">{String(item.vehicle ?? '')}</span>
                <span className={`text-xs font-semibold ${daysLeft <= 7 ? 'text-red-600' : daysLeft <= 21 ? 'text-amber-600' : 'text-neutral-600'}`}>
                  {String(item.daysLeft ?? '')}d left
                </span>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-neutral-500">
                {String(item.status ?? '') && <span>{String(item.status)}</span>}
                {String(item.cce ?? '') && <span>CCE: {String(item.cce)}</span>}
                {String(item.customer ?? '') && <span className="truncate max-w-[150px]">{String(item.customer)}</span>}
              </div>
              {String(item.remarks ?? '') && (
                <p className="text-xs text-neutral-400 truncate">{String(item.remarks)}</p>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
