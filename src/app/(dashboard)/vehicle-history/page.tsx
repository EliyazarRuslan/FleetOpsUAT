'use client';

import { useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import EmptyState from '@/components/ui/EmptyState';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import SearchHero from './_components/SearchHero';
import RecentSearches from './_components/RecentSearches';
import { rememberRecent } from './_lib/recentSearches';
import VehicleHistoryView from './_components/VehicleHistoryView';
import VehicleMovementHistoryTab from '@/components/fleet/tabs/VehicleMovementHistoryTab';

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
      rememberRecent(next);
      router.push(`/vehicle-history?${new URLSearchParams({ vehicle: next })}`);
    },
    [router],
  );

  if (permissions.loaded && !permissions.canView) {
    return (
      <Page layout="flat">
        <PageHeader title="Vehicle History" />
        <EmptyState
          tone="error"
          title="You can't view vehicle history"
          description="Ask an admin for the Vehicle History module permission."
        />
      </Page>
    );
  }

  return (
    <Page layout="flat">
      <PageHeader title="Vehicle History" description="Search a vehicle to view its operational history." />
      <SearchHero onSelect={selectVehicle} vehicle={vehicle} />
      {vehicle ? (
        // Keyed on the plate: a new vehicle starts from a clean range and
        // filter selection instead of inheriting the previous one.
        <VehicleHistoryView key={vehicle} vehicleNumber={vehicle} />
      ) : (
        <>
          <RecentSearches onSelect={selectVehicle} />
          <section aria-labelledby="recent-movements" className="flat-section">
            <h2 id="recent-movements" className="section-title">Recent vehicle movements</h2>
            <p className="text-sm text-neutral-500">Select a vehicle to open its full history.</p>
          </section>
          {/* A sibling of the heading section, not inside it: its toolbar band and table own the gutter. */}
          <VehicleMovementHistoryTab onSelectVehicle={selectVehicle} />
        </>
      )}
    </Page>
  );
}
