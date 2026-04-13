'use client';

import { useQuery } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';

interface Booking {
  id: string;
  assetnum: string;
  customer_name: string;
  customer_code: string;
  start_date: string;
  end_date: string;
  status: string;
  daily_rate: number | null;
  total_amount: number | null;
  notes: string | null;
  created_at: string;
}

function statusColor(status: string): string {
  const s = status.toUpperCase();
  if (s === 'CONFIRMED') return 'bg-emerald-100 text-emerald-700';
  if (s === 'PENDING') return 'bg-amber-100 text-amber-700';
  if (s === 'CANCELLED') return 'bg-red-100 text-red-700';
  if (s === 'COMPLETED') return 'bg-sky-100 text-sky-700';
  return 'bg-neutral-100 text-neutral-600';
}

export default function BookingsPage() {
  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: Booking[] }>({
    queryKey: ['bookings'],
    queryFn: async () => {
      const res = await fetch('/api/bookings');
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json;
    },
    retry: 1,
  });

  const bookings = data?.data ?? [];

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader eyebrow="Bookings" title="Rental bookings" description={`${bookings.length} bookings`} />

      <div className="card overflow-hidden p-0">
        {isLoading ? (
          <div className="flex items-center justify-center py-20" role="status" aria-busy="true">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
          </div>
        ) : isError ? (
          <EmptyState
            tone="error"
            title="Couldn't load bookings"
            description="The bookings service is unavailable."
            action={
              <button
                onClick={() => refetch()}
                className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-charcoal hover:bg-neutral-50"
              >
                Retry
              </button>
            }
          />
        ) : bookings.length === 0 ? (
          <EmptyState title="No bookings yet" description="Bookings from GBCR Platform will appear here once created." />
        ) : (
          <>
            {/* Desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100 bg-neutral-50/50">
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Vehicle</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Customer</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Period</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Rate</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Total</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Status</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {bookings.map((b) => (
                    <tr key={b.id} className="hover:bg-neutral-50/50 transition-colors">
                      <td className="px-4 py-3 font-semibold text-charcoal">{b.assetnum}</td>
                      <td className="px-4 py-3 text-neutral-600">
                        <div className="font-medium">{b.customer_name}</div>
                        <div className="text-xs text-neutral-400">{b.customer_code}</div>
                      </td>
                      <td className="px-4 py-3 text-neutral-500 text-xs">
                        {new Date(b.start_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}
                        {' — '}
                        {new Date(b.end_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </td>
                      <td className="px-4 py-3 text-neutral-600">{b.daily_rate ? `$${b.daily_rate}/day` : '—'}</td>
                      <td className="px-4 py-3 font-medium text-charcoal">{b.total_amount ? `$${b.total_amount.toLocaleString()}` : '—'}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusColor(b.status)}`}>
                          {b.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-neutral-500 max-w-[200px] truncate text-xs">{b.notes ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile */}
            <div className="md:hidden divide-y divide-neutral-100">
              {bookings.map((b) => (
                <div key={b.id} className="px-4 py-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-charcoal">{b.assetnum}</p>
                      <p className="text-xs text-neutral-500 truncate">{b.customer_name}</p>
                      <p className="text-[11px] text-neutral-400">{b.customer_code}</p>
                    </div>
                    <span className={`shrink-0 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusColor(b.status)}`}>
                      {b.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                    <span>
                      {new Date(b.start_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}
                      {' — '}
                      {new Date(b.end_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                    {b.daily_rate && <span>${b.daily_rate}/day</span>}
                    {b.total_amount && <span className="font-medium text-charcoal">${b.total_amount.toLocaleString()}</span>}
                  </div>
                  {b.notes && <p className="text-xs text-neutral-500 line-clamp-2">{b.notes}</p>}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
