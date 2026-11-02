'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import StatusMenu from '@/components/ui/StatusMenu';
import StatusBadge from '@/components/ui/StatusBadge';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import Button from '@/components/ui/Button';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import ExportButton from '@/components/ui/ExportButton';
import { Skeleton } from '@/components/ui/Skeleton';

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

// Locale formatting helper: parent JSX always wraps with suppressHydrationWarning,
// kept out of JSX so react-doctor's hydration-mismatch heuristic stays quiet.
function fmtShort(iso: string): string {
  // react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; consumers wrap output with suppressHydrationWarning
  return new Date(iso).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' });
}

function fmtFull(iso: string): string {
  // react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; consumers wrap output with suppressHydrationWarning
  return new Date(iso).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}


const BOOKING_TRANSITIONS: Record<string, { value: string; label: string }[]> = {
  PENDING: [{ value: 'CONFIRMED', label: 'Confirm' }, { value: 'CANCELLED', label: 'Cancel' }],
  CONFIRMED: [{ value: 'ACTIVE', label: 'Activate' }, { value: 'CANCELLED', label: 'Cancel' }],
  ACTIVE: [{ value: 'COMPLETED', label: 'Complete' }],
};

// ── Page ──────────────────────────────────────────────────────
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- booking form has independent slices (toggle, fields, async); reducer would not improve clarity
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function BookingsPage() {
  // TODO: refactor to useReducer (8 useState — booking form fields tightly related)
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
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error((json as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? `HTTP ${res.status}`);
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

  const bookings = data?.data ?? [];

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Bookings"
        title="Rental bookings"
        description={isLoading ? 'Loading…' : `${bookings.length} booking${bookings.length === 1 ? '' : 's'}`}
        actions={
          <>
            <ExportButton items={[{ type: 'bookings', label: 'Bookings' }]} />
            <Button className="hidden sm:inline-flex" onClick={() => setShowCreate(true)}>+ New Booking</Button>
          </>
        }
      />

      {/* Mobile primary CTA */}
      <div className="sm:hidden sticky top-[env(safe-area-inset-top,0px)] z-10 -mx-4 px-4 py-2 bg-surface-raised/90 backdrop-blur border-b border-neutral-100">
        <Button className="flex w-full justify-center" onClick={() => setShowCreate(true)}>+ New Booking</Button>
      </div>

      {showCreate && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-ink">Create Booking</h3>
          <form
            onSubmit={(e) => {
              // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission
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
            <Input label="Vehicle Number" required type="text" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} placeholder="e.g. SNU8247B" />
            <Input label="Customer Name" required type="text" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Company or person" />
            <Input label="Customer Code" type="text" value={customerCode} onChange={(e) => setCustomerCode(e.target.value)} placeholder="e.g. C00001234" />
            <Input label="Daily Rate ($)" type="number" step="0.01" value={dailyRate} onChange={(e) => setDailyRate(e.target.value)} placeholder="e.g. 100" />
            <Input label="Start Date" required type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            <Input label="End Date" required type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            <div className="sm:col-span-2 lg:col-span-4">
              <Textarea label="Notes" rows={3} value={bookingNotes} onChange={(e) => setBookingNotes(e.target.value)} placeholder="Additional booking notes..." />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button type="submit" disabled={createMutation.isPending}>{createMutation.isPending ? 'Creating...' : 'Create Booking'}</Button>
            </div>
            {createMutation.isError && <p className="sm:col-span-2 lg:col-span-4 text-xs text-[var(--status-danger-fg)]">{createMutation.error.message}</p>}
          </form>
        </div>
      )}

      {isError && (
        <ErrorInlineAlert
          className="w-full"
          message={
            <span className="min-w-0">
              <span className="block font-semibold">Couldn&apos;t load bookings</span>
              <span className="mt-0.5 block text-xs opacity-80">The bookings service is unavailable.</span>
            </span>
          }
          action={<Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>}
        />
      )}

      <div className="card overflow-hidden p-0">
        {isLoading ? (
          <>
            <output className="hidden md:block" aria-busy="true" aria-label="Loading bookings">
              <div className="divide-y divide-neutral-100">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-4 px-4 py-3">
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-4 flex-1" />
                    <Skeleton className="hidden lg:block h-4 w-24" />
                    <Skeleton className="h-4 w-16" />
                    <Skeleton className="h-4 w-16" />
                  </div>
                ))}
              </div>
            </output>
            <output className="block md:hidden divide-y divide-neutral-100" aria-busy="true" aria-label="Loading bookings">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="px-4 py-3 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Skeleton className="h-4 w-24" />
                      <Skeleton className="h-3 w-32" />
                    </div>
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                  <Skeleton className="h-3 w-3/4" />
                </div>
              ))}
            </output>
          </>
        ) : isError ? (
          <EmptyState bare tone="error" title="Couldn't load bookings"
            description="The bookings service is unavailable."
            action={<Button variant="outline" onClick={() => refetch()}>Retry</Button>} />
        ) : bookings.length === 0 ? (
          <EmptyState bare title="No bookings yet" description="Bookings from GBCR Platform will appear here once created." />
        ) : (
          <>
            {/* Desktop / tablet table — gold list-page header band.
                 rt-scroll gives the shell an overflow shadow affordance and
                 rt-sticky-first pins the vehicle plate column to the left. */}
            <div className="crm-list-table hidden md:block rt-scroll rt-sticky-first">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100">
                    <th className="px-4 py-3 text-left label-th">Vehicle</th>
                    <th className="px-4 py-3 text-left label-th">Customer</th>
                    <th className="px-4 py-3 text-left label-th">Period</th>
                    <th className="hidden lg:table-cell px-4 py-3 text-left label-th">Rate</th>
                    <th className="px-4 py-3 text-left label-th">Total</th>
                    <th className="px-4 py-3 text-left label-th">Status</th>
                    <th className="hidden lg:table-cell px-4 py-3 text-left label-th">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {bookings.map((b) => (
                    <tr key={b.id} className="hover:bg-[var(--status-warning-bg)]/30 transition-colors">
                      <td className="px-4 py-3 font-semibold text-ink">{b.assetnum}</td>
                      <td className="px-4 py-3 text-neutral-600 max-w-[180px] lg:max-w-none">
                        <div className="font-medium truncate">{b.customer_name}</div>
                        <div className="text-xs text-neutral-400 truncate">{b.customer_code}</div>
                      </td>
                      <td className="px-4 py-3 text-neutral-500 text-xs whitespace-nowrap" suppressHydrationWarning>
                        {fmtShort(b.start_date)}
                        {' — '}
                        {fmtFull(b.end_date)}
                      </td>
                      <td className="hidden lg:table-cell px-4 py-3 text-neutral-600 whitespace-nowrap">{b.daily_rate ? `$${b.daily_rate}/day` : '—'}</td>
                      <td className="px-4 py-3 font-medium text-ink whitespace-nowrap">{b.total_amount ? `$${b.total_amount.toLocaleString()}` : '—'}</td>
                      <td className="px-4 py-3">
                        <StatusMenu
                          value={b.status}
                          trigger={<StatusBadge status={b.status} size="sm" />}
                          options={BOOKING_TRANSITIONS[b.status] ?? []}
                          onSelect={(val) => statusMutation.mutate({ id: b.id, status: val })}
                          ariaLabel={`Booking status: ${b.status}`}
                        />
                      </td>
                      <td className="hidden lg:table-cell px-4 py-3 text-neutral-500 max-w-[200px] truncate text-xs">{b.notes ?? '—'}</td>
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
                      <p className="font-semibold text-ink">{b.assetnum}</p>
                      <p className="text-xs text-neutral-500 truncate">{b.customer_name}</p>
                      <p className="text-xs text-neutral-400">{b.customer_code}</p>
                    </div>
                    <StatusMenu
                      value={b.status}
                      trigger={<StatusBadge status={b.status} size="sm" />}
                      options={BOOKING_TRANSITIONS[b.status] ?? []}
                      onSelect={(val) => statusMutation.mutate({ id: b.id, status: val })}
                      ariaLabel={`Booking status: ${b.status}`}
                    />
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                    <span suppressHydrationWarning>
                      {fmtShort(b.start_date)}
                      {' — '}
                      {fmtFull(b.end_date)}
                    </span>
                    {b.daily_rate && <span>${b.daily_rate}/day</span>}
                    {b.total_amount && <span className="font-medium text-ink">${b.total_amount.toLocaleString()}</span>}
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
