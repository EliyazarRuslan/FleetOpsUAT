'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import type { OpenRentalVehicle } from '@/lib/mobile/types';

function buildFormUrl(
  mode: 'check-out' | 'check-in',
  vehicle: OpenRentalVehicle,
): string {
  const params = new URLSearchParams({
    vehicle: vehicle.vehicleNumber,
    jobId: vehicle.jobId,
  });
  if (vehicle.detailNo) params.set('detailNo', vehicle.detailNo);
  return `/m/rentals/${mode}?${params.toString()}`;
}

export default function RentalsLandingPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();
  const searchParams = useSearchParams();
  const jobId = searchParams.get('jobId');
  const [selected, setSelected] = useState<OpenRentalVehicle | null>(null);

  const { data: vehicles = [], isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['mobile-rental-vehicles', jobId],
    queryFn: ({ signal }) => {
      const qs = jobId ? `?jobId=${encodeURIComponent(jobId)}` : '';
      return mobileApi.get<OpenRentalVehicle[]>(`/api/mobile/rentals/vehicles${qs}`, signal);
    },
    staleTime: 30_000,
    retry: (count, err) => {
      if (err instanceof MobileApiError && err.status === 401) return false;
      return count < 2;
    },
  });

  if (isError && error instanceof MobileApiError && error.status === 401) {
    logout();
    router.replace('/m/login');
    return null;
  }

  const hasOpenRentalVehicles = vehicles.length > 0;

  // Plain computation — a useMemo here sat below the 401 early-return and
  // broke the Rules of Hooks (hook order changed across renders).
  const subtitle =
    jobId && hasOpenRentalVehicles
      ? 'Select a vehicle for this open rental'
      : hasOpenRentalVehicles
        ? 'Open rental vehicles assigned to you'
        : 'Vehicle check-out & check-in';

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader title="Rentals" subtitle={subtitle} />

      <div className="mx-auto w-full max-w-lg flex-1 px-4 py-6">
        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner size="lg" />
          </div>
        ) : isError ? (
          <div className="space-y-3">
            <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error instanceof Error ? error.message : 'Could not load vehicles.'}
            </p>
            <Button variant="outline" className="w-full" onClick={() => void refetch()} loading={isFetching}>
              Try again
            </Button>
          </div>
        ) : hasOpenRentalVehicles ? (
          <div className="space-y-3">
            {vehicles.map((vehicle) => (
              <button
                key={`${vehicle.jobId}-${vehicle.role}-${vehicle.vehicleNumber}`}
                type="button"
                onClick={() => setSelected(vehicle)}
                className="flex w-full items-center gap-4 rounded-2xl border border-neutral-200 bg-white p-4 text-left transition-all hover:border-neutral-300 hover:shadow-sm active:scale-[0.99]"
              >
                <span className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-sm font-bold text-sky-700">
                  {vehicle.role === 'replacement' ? 'R' : 'V'}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold text-neutral-900">
                    {vehicle.vehicleNumber}
                  </span>
                  {vehicle.vehicleModel && (
                    <span className="mt-0.5 block truncate text-sm text-neutral-500">
                      {vehicle.vehicleModel}
                    </span>
                  )}
                  <span className="mt-1 block text-xs text-neutral-500">
                    {vehicle.role === 'replacement' ? 'Replacement vehicle' : 'Primary vehicle'}
                    {vehicle.detailNo ? (
                      <> · Detail <span className="font-mono font-semibold">{vehicle.detailNo}</span></>
                    ) : null}
                  </span>
                </span>
                <svg className="size-5 shrink-0 text-neutral-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <ActionCard
              title="Check Out"
              description="Hand a vehicle to a customer"
              tone="out"
              onClick={() => router.push('/m/rentals/check-out')}
            />
            <ActionCard
              title="Check In"
              description="Receive a returned vehicle"
              tone="in"
              onClick={() => router.push('/m/rentals/check-in')}
            />
          </div>
        )}

        <div className="mt-8 rounded-xl border border-[var(--color-warm-border)] bg-white/60 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[var(--color-primary-dark)]">
            What you&apos;ll record
          </p>
          <ul className="mt-3 flex flex-col gap-2 text-sm text-neutral-600">
            <li className="flex items-start gap-2">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--color-primary)]" aria-hidden />
              Vehicle number, mileage, and fuel level
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--color-primary)]" aria-hidden />
              Condition checklist and any damage notes
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--color-primary)]" aria-hidden />
              Photos and the customer&apos;s confirmation
            </li>
          </ul>
        </div>
      </div>

      <Dialog
        isOpen={selected !== null}
        onClose={() => setSelected(null)}
        variant="sheet-bottom"
        ariaLabel="Rental action"
        header={
          selected ? (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-label text-neutral-400">
                Choose action
              </p>
              <h2 className="font-display text-lg font-bold text-charcoal">{selected.vehicleNumber}</h2>
              {selected.detailNo && (
                <p className="text-xs text-neutral-500">
                  Detail No. <span className="font-mono font-semibold">{selected.detailNo}</span>
                </p>
              )}
            </div>
          ) : null
        }
      >
        {selected && (
          <div className="flex flex-col gap-3 px-1 pb-2">
            <Button
              size="lg"
              className="w-full"
              onClick={() => router.push(buildFormUrl('check-out', selected))}
            >
              Check Out
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="w-full"
              onClick={() => router.push(buildFormUrl('check-in', selected))}
            >
              Check In
            </Button>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function ActionCard({
  title,
  description,
  tone,
  onClick,
}: {
  title: string;
  description: string;
  tone: 'out' | 'in';
  onClick: () => void;
}) {
  const accent =
    tone === 'out'
      ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]'
      : 'border-emerald-300 bg-emerald-50 text-emerald-700';

  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-4 rounded-2xl border border-neutral-200 bg-white p-5 text-left transition-all hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-md active:translate-y-0"
    >
      <span className={`flex size-14 shrink-0 items-center justify-center rounded-xl border ${accent}`} aria-hidden>
        {tone === 'out' ? '↗' : '↙'}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold text-neutral-900">{title}</span>
        <span className="mt-0.5 block text-sm text-neutral-500">{description}</span>
      </span>
    </button>
  );
}
