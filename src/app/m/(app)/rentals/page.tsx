'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import type { OpenRentalVehicle } from '@/lib/mobile/types';
import type { RentalMode } from './_lib/rentalModes';
import { ModeChoice, RecordExplainer, VehicleActionSheet, VehicleList } from './_components/RentalPicker';
import RentalAgreementNotice from './_components/RentalAgreementNotice';
import { useRentalAgreement } from './_lib/useRentalAgreement';

function buildFormUrl(mode: RentalMode, vehicle: OpenRentalVehicle): string {
  const params = new URLSearchParams({
    vehicle: vehicle.vehicleNumber,
    jobId: vehicle.jobId,
  });
  if (vehicle.detailNo) params.set('detailNo', vehicle.detailNo);
  return `/m/rentals/${mode}?${params.toString()}`;
}

function headerSubtitle(jobId: string | null, hasOpenRentalVehicles: boolean): string {
  if (!hasOpenRentalVehicles) return 'Hand out & receive back';
  return jobId ? 'Select a vehicle for this open rental' : 'Open rental vehicles assigned to you';
}

export default function RentalsLandingPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();
  const searchParams = useSearchParams();
  const jobId = searchParams.get('jobId');
  const [selected, setSelected] = useState<OpenRentalVehicle | null>(null);
  const agreement = useRentalAgreement(jobId ?? '');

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
  const subtitle = headerSubtitle(jobId, hasOpenRentalVehicles);

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader title="Rentals" subtitle={subtitle} />

      <div className="mx-auto flex w-full max-w-lg md:max-w-none flex-1 flex-col gap-4 px-4 py-4">
        <RentalAgreementNotice jobId={jobId ?? ''} agreement={agreement} />
        <RentalsContent
          isLoading={isLoading}
          isError={isError}
          error={error}
          isFetching={isFetching}
          vehicles={vehicles}
          onRetry={() => void refetch()}
          onSelect={setSelected}
          onOpenForm={(mode) => router.push(`/m/rentals/${mode}`)}
        />
        <RecordExplainer />
      </div>

      <VehicleActionSheet
        selected={selected}
        onClose={() => setSelected(null)}
        onPick={(mode, vehicle) => router.push(buildFormUrl(mode, vehicle))}
      />
    </div>
  );
}

/** Loading / error / assigned vehicles / generic hand-out & receive-back — the top slot. */
function RentalsContent({
  isLoading,
  isError,
  error,
  isFetching,
  vehicles,
  onRetry,
  onSelect,
  onOpenForm,
}: {
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  isFetching: boolean;
  vehicles: OpenRentalVehicle[];
  onRetry: () => void;
  onSelect: (vehicle: OpenRentalVehicle) => void;
  onOpenForm: (mode: RentalMode) => void;
}) {
  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }
  if (isError) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load your rental vehicles"
        description={error instanceof Error ? error.message : 'Check your signal and try again.'}
        action={
          <Button variant="command" size="lg" className="text-mobile-body" onClick={onRetry} loading={isFetching}>
            Try again
          </Button>
        }
      />
    );
  }
  if (vehicles.length > 0) {
    return <VehicleList vehicles={vehicles} onSelect={onSelect} />;
  }
  return (
    <section aria-labelledby="rental-any" className="flex flex-col gap-3">
      <div>
        <h2 id="rental-any" className="m-0 text-mobile-body font-semibold text-charcoal">No rental vehicle assigned to you</h2>
        <p className="text-mobile-support text-neutral-600">You can still record a hand-out or a return by plate.</p>
      </div>
      <ModeChoice mode="check-out" primary onClick={() => onOpenForm('check-out')} />
      <ModeChoice mode="check-in" onClick={() => onOpenForm('check-in')} />
    </section>
  );
}
