'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import StatusMenu from '@/components/ui/StatusMenu';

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
  const [showCreate, setShowCreate] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerCode, setCustomerCode] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [dailyRate, setDailyRate] = useState('');
  const [bookingNotes, setBookingNotes] = useState('');
  const queryClient = useQueryClient();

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

  const createMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      setShowCreate(false);
      setVehicleNumber(''); setCustomerName(''); setCustomerCode('');
      setStartDate(''); setEndDate(''); setDailyRate(''); setBookingNotes('');
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const res = await fetch(`/api/bookings/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
    },
  });

  const BOOKING_TRANSITIONS: Record<string, { value: string; label: string }[]> = {
    PENDING: [{ value: 'CONFIRMED', label: 'Confirm' }, { value: 'CANCELLED', label: 'Cancel' }],
    CONFIRMED: [{ value: 'ACTIVE', label: 'Activate' }, { value: 'CANCELLED', label: 'Cancel' }],
    ACTIVE: [{ value: 'COMPLETED', label: 'Complete' }],
  };

  const bookings = data?.data ?? [];

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Bookings"
        title="Rental bookings"
        description={`${bookings.length} bookings`}
        actions={
          <button
            onClick={() => setShowCreate(true)}
            className="min-h-[40px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800"
          >
            + New Booking
          </button>
        }
      />

      {showCreate && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-charcoal">Create Booking</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate({
                vehicleNumber,
                customerName,
                customerCode: customerCode || undefined,
                startDate,
                endDate,
                dailyRate: dailyRate ? parseFloat(dailyRate) : undefined,
                notes: bookingNotes || undefined,
              });
            }}
            className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div>
              <label className="label-th">Vehicle Number *</label>
              <input type="text" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} placeholder="e.g. SNU8247B" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" required />
            </div>
            <div>
              <label className="label-th">Customer Name *</label>
              <input type="text" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Company or person" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" required />
            </div>
            <div>
              <label className="label-th">Customer Code</label>
              <input type="text" value={customerCode} onChange={(e) => setCustomerCode(e.target.value)} placeholder="e.g. C00001234" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
            </div>
            <div>
              <label className="label-th">Daily Rate ($)</label>
              <input type="number" step="0.01" value={dailyRate} onChange={(e) => setDailyRate(e.target.value)} placeholder="e.g. 100" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
            </div>
            <div>
              <label className="label-th">Start Date *</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" required />
            </div>
            <div>
              <label className="label-th">End Date *</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" required />
            </div>
            <div className="sm:col-span-2">
              <label className="label-th">Notes</label>
              <input type="text" value={bookingNotes} onChange={(e) => setBookingNotes(e.target.value)} placeholder="Optional notes..." className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm text-neutral-600 hover:bg-neutral-50">Cancel</button>
              <button type="submit" disabled={createMutation.isPending} className="min-h-[40px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">{createMutation.isPending ? 'Creating...' : 'Create Booking'}</button>
            </div>
            {createMutation.isError && <p className="sm:col-span-2 lg:col-span-4 text-xs text-red-600">{createMutation.error.message}</p>}
          </form>
        </div>
      )}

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
                        <StatusMenu
                          value={b.status}
                          trigger={<span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusColor(b.status)}`}>{b.status}</span>}
                          options={BOOKING_TRANSITIONS[b.status] ?? []}
                          onSelect={(val) => statusMutation.mutate({ id: b.id, status: val })}
                          ariaLabel={`Booking status: ${b.status}`}
                        />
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
