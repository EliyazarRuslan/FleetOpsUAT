'use client';

import { useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import EmptyState from '@/components/ui/EmptyState';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import SearchHero from './_components/SearchHero';
import VehicleHistoryView from './_components/VehicleHistoryView';

/**
 * Vehicle History — one vehicle number in, everything that ever happened to it
 * out. Search-first: the page is a search box until a plate is chosen, and the
 * chosen plate lives in the URL so a lookup can be pasted to a colleague.
 */
export default function VehicleHistoryPage() {
  // Web API method bindings need `this`; destructuring would throw at runtime.
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.push needs `this` bound
  const router = useRouter();

  const vehicle = (searchParams.get('vehicle') ?? '').trim().toUpperCase();
  const permissions = useModulePermissions('vehicle-history');

  const selectVehicle = useCallback(
    (vehicleNumber: string) => {
      const next = vehicleNumber.trim().toUpperCase();
      if (!next) return;
      router.push(`/vehicle-history?${new URLSearchParams({ vehicle: next })}`);
    },
    [router],
  );

  if (permissions.loaded && !permissions.canView) {
    return (
      <div className="page-container animate-fade-in">
        <EmptyState
          tone="error"
          title="You can't view vehicle history"
          description="Ask an admin for the Vehicle History module permission."
        />
      </div>
    );
  }

  return (
    <div className="page-container-fluid animate-fade-in space-y-4">
      <SearchHero onSelect={selectVehicle} selected={Boolean(vehicle)} />
      {vehicle ? (
        <>
          {/* Keyed on the plate: a new vehicle starts from a clean range and
              filter selection instead of inheriting the previous one. */}
          <VehicleHistoryView key={vehicle} vehicleNumber={vehicle} />
        </>
      ) : (
        <div className="card p-5 text-sm text-neutral-600">Search a vehicle number to view its jobs, recovery cases, workshop visits and other recorded activity. Select an event to see its details and attachments.</div>
      )}
    </div>
  );
}
