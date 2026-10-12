'use client';

import { Suspense } from 'react';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Tabs, { type TabItem } from '@/components/ui/tabs';
import FleetUploadSection from '@/components/data-load/FleetUploadSection';
import FixedUploadSection from '@/components/data-load/FixedUploadSection';
import { SkeletonBlock } from '@/components/ui/PageSkeleton';
import { useUrlEnum } from '@/hooks/useUrlState';
import { LOADERS, LOADER_KEYS, loaderSpec, type LoaderKey } from '@/components/data-load/loaders';

/**
 * Data Load — admin hub for Excel-based register loads. Each loader owns its
 * import semantics:
 *   Fleet Listing         — dynamic column mapping, upsert by vehicle_no
 *   Replacement Pool      — fixed "Replacement Pool" sheet, upsert by plate
 *   Vehicle Availability  — 3 fixed sheets, full replace per source tab
 *
 * Route access is super_admin (nav + API routes both enforce it).
 */

const TABS: TabItem<LoaderKey>[] = LOADERS.map((l) => ({ id: l.key, label: l.name }));

export default function DataLoadPage() {
  // The open loader lives in `?tab=`; useSearchParams needs a Suspense boundary.
  return (
    <Suspense fallback={<SkeletonBlock className="h-64" />}>
      <DataLoad />
    </Suspense>
  );
}

function DataLoad() {
  const [active, setActive] = useUrlEnum<LoaderKey>('tab', LOADER_KEYS, 'fleet');

  return (
    <Page>
      <PageHeader
        title="Data Load"
        description="Upload ops workbooks into FleetOps registers. Each loader previews what will change before anything is written."
      />

      <Tabs items={TABS} value={active} onChange={setActive} ariaLabel="Data loaders" />

      {active === 'fleet' && <FleetUploadSection />}

      {active === 'replacement-pool' && (
        <FixedUploadSection
          spec={loaderSpec('replacement-pool')}
          endpointBase="/api/replacements/upload"
          commitNote="Existing pool vehicles are updated from the sheet and new plates are added. Live assignments (replacement for) and vehicles missing from the sheet are untouched."
        />
      )}

      {active === 'vehicle-availability' && (
        <FixedUploadSection
          spec={loaderSpec('vehicle-availability')}
          endpointBase="/api/vehicle-availability/upload"
          commitNote="Full replace per tab: all existing rows in each tab (AVAILABLE / LOUST / LONG TERM) are deleted, then the sheet rows are loaded. Edits made in the app since the last load are overwritten."
        />
      )}
    </Page>
  );
}
