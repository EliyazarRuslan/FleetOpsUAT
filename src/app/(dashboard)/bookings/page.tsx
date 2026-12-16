'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PlateCell, TruncCell } from '@/components/ui/table';
import { fmtDate } from '@/lib/format/date';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import StatusMenu from '@/components/ui/StatusMenu';
import StatusBadge from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import ExportButton from '@/components/ui/ExportButton';
import ErrorState from '@/components/ui/ErrorState';
import { fmtCount, fmtMoney } from '@/lib/format/number';
import { Skeleton } from '@/components/ui/Skeleton';
import BookingFormModal from './_components/BookingFormModal';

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

const BOOKING_TRANSITIONS: Record<string, { value: string; label: string }[]> = {
  PENDING: [{ value: 'CONFIRMED', label: 'Confirm' }, { value: 'CANCELLED', label: 'Cancel' }],
  CONFIRMED: [{ value: 'ACTIVE', label: 'Activate' }, { value: 'CANCELLED', label: 'Cancel' }],
  ACTIVE: [{ value: 'COMPLETED', label: 'Complete' }],
};

// ── Page ──────────────────────────────────────────────────────
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function BookingsPage() {
  const [showCreate, setShowCreate] = useState(false);
  const queryClient = useQueryClient();

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: Booking[] }>({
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
    <Page>
      <PageHeader
        title="Rental bookings"
        description={isLoading ? 'Loading…' : fmtCount(bookings.length, 'booking')}
        actions={
          <>
            <ExportButton items={[{ type: 'bookings', label: 'Bookings' }]} rowCount={data ? bookings.length : undefined} />
            <Button className="hidden sm:inline-flex" onClick={() => setShowCreate(true)}>+ New booking</Button>
          </>
        }
      />

      {/* Mobile primary CTA */}
      <div className="sm:hidden sticky top-[env(safe-area-inset-top,0px)] z-10 -mx-4 px-4 py-2 bg-surface-raised/90 backdrop-blur border-b border-neutral-100">
        <Button className="flex w-full justify-center" onClick={() => setShowCreate(true)}>+ New booking</Button>
      </div>

      {showCreate && <BookingFormModal onClose={() => setShowCreate(false)} />}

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
                    <Skeleton className="h-5 w-16 rounded-sm" />
                  </div>
                  <Skeleton className="h-3 w-3/4" />
                </div>
              ))}
            </output>
          </>
        ) : isError ? (
          <ErrorState bare what="bookings" error={error} onRetry={refetch} />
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
                      <td className="px-4 py-3"><PlateCell plate={b.assetnum} className="font-semibold" /></td>
                      <td className="px-4 py-3 text-neutral-600 max-w-[180px] lg:max-w-none">
                        <div className="font-medium truncate">{b.customer_name}</div>
                        <div className="text-xs text-neutral-500 truncate">{b.customer_code}</div>
                      </td>
                      <td className="px-4 py-3 text-neutral-500 text-xs whitespace-nowrap tabular-nums">
                        {fmtDate(b.start_date, '—')}
                        {' — '}
                        {fmtDate(b.end_date, '—')}
                      </td>
                      <td className="hidden lg:table-cell px-4 py-3 text-neutral-600 whitespace-nowrap">{b.daily_rate ? `${fmtMoney(b.daily_rate)}/day` : '—'}</td>
                      <td className="px-4 py-3 font-medium text-ink whitespace-nowrap">{b.total_amount ? fmtMoney(b.total_amount) : '—'}</td>
                      <td className="px-4 py-3">
                        <StatusMenu
                          value={b.status}
                          trigger={<StatusBadge status={b.status} size="sm" />}
                          options={BOOKING_TRANSITIONS[b.status] ?? []}
                          onSelect={(val) => statusMutation.mutate({ id: b.id, status: val })}
                          ariaLabel={`Booking status: ${b.status}`}
                        />
                      </td>
                      <td className="hidden lg:table-cell px-4 py-3 text-neutral-500 max-w-[200px] text-xs"><TruncCell text={b.notes} className="max-w-[200px]" /></td>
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
                      <p><PlateCell plate={b.assetnum} className="font-semibold" /></p>
                      <p className="text-xs text-neutral-500 truncate">{b.customer_name}</p>
                      <p className="text-xs text-neutral-500">{b.customer_code}</p>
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
                    <span>
                      {fmtDate(b.start_date, '—')}
                      {' — '}
                      {fmtDate(b.end_date, '—')}
                    </span>
                    {b.daily_rate && <span>{fmtMoney(b.daily_rate)}/day</span>}
                    {b.total_amount && <span className="font-medium text-ink">{fmtMoney(b.total_amount)}</span>}
                  </div>
                  {b.notes && <p className="text-xs text-neutral-500 line-clamp-2">{b.notes}</p>}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Page>
  );
}
