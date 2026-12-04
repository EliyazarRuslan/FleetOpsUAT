'use client';

import { Suspense, useState, useTransition } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Tabs from '@/components/ui/tabs';
import ViewToggle, { type ModuleView } from '@/components/replacements/ViewToggle';
import AvailabilityRegister from '@/components/vehicle-availability/AvailabilityRegister';
import StandbyVehicleTab from '@/components/vehicle-availability/StandbyVehicleTab';
import UniversalVehicleSearch from '@/components/vehicle-availability/UniversalVehicleSearch';
import { isTabKey } from '@/components/vehicle-availability/types';
import type { LocateTab } from '@/lib/vehicleLocate';
import { resolvePoolStatus } from './_lib/replacementsUrl';
import { useUniversalSearch } from './_lib/useUniversalSearch';
import { COMBINED_TABS } from './_lib/combinedTabs';
import LoadingSkeleton from './_components/LoadingSkeleton';
import PoolTab from './_components/PoolTab';

function resolveTab(raw: string | null): LocateTab {
  const tab = raw ?? 'pool';
  return tab === 'pool' || tab === 'standby' || isTabKey(tab) ? tab : 'pool';
}

/** Table | Board view, persisted per user (SSR-safe init). */
function usePersistedView() {
  const [view, setView] = useState<ModuleView>(() => {
    if (typeof window === 'undefined') return 'table';
    try { return (localStorage.getItem('replacements-view') as ModuleView) || 'table'; } catch { return 'table'; }
  });
  const persist = (v: ModuleView) => {
    setView(v);
    try { localStorage.setItem('replacements-view', v); } catch (e) { console.error('[replacements] persist view failed:', e); }
  };
  return [view, persist] as const;
}

/** Placeholder shown while a tab switch is in flight, so the old tab never sits there looking current. */
function TabSwitching() {
  return (
    <div className="overflow-hidden border-b border-[var(--color-warm-border)]" aria-live="polite">
      <p className="sr-only">Loading tab…</p>
      <LoadingSkeleton />
    </div>
  );
}

function CombinedPageInner() {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();
  const tab = resolveTab(searchParams.get('tab'));
  const assignParam = searchParams.get('assign');
  const status = resolvePoolStatus(searchParams.get('status'));
  const ready = searchParams.get('ready') === '1';
  const [switching, startSwitch] = useTransition();
  const [view, setView] = usePersistedView();

  // Universal search — one value for every tab, mirrored to ?q= so a jump to
  // another tab (or a shared link) keeps the plate the user was looking for.
  const { search, onChange: setSearch, navigate } = useUniversalSearch({
    router, tab, assign: assignParam, initial: searchParams.get('q') ?? '', status, ready,
  });

  const handleTabChange = (next: string) => {
    if (next !== tab) startSwitch(() => navigate({ tab: next }));
  };

  // Board applies to the pool + availability registers; Standby is table-only.
  // Assign mode forces the table (row-click assign flow), so the toggle hides.
  const assigning = tab === 'pool' && Boolean(assignParam);
  const showToggle = (tab === 'pool' || isTabKey(tab)) && !assigning;
  const searchControl = <UniversalVehicleSearch value={search} onChange={setSearch} currentTab={tab} onJump={handleTabChange} />;

  return (
    <Page layout="flat">
      <PageHeader title="Replacements" description="Replacement pool, availability registers and the standby list" />

      <div className="flat-band replacements-tabs-band flex flex-wrap items-center gap-3">
        <Tabs items={COMBINED_TABS} value={tab} onChange={handleTabChange} ariaLabel="Replacements sections" className="flex-1" />
        {showToggle && <ViewToggle view={view} onChange={setView} />}
      </div>

      {switching ? (
        <TabSwitching />
      ) : tab === 'pool' ? (
        <PoolTab view={view} search={search} searchControl={searchControl} statusFilter={status} readyOnly={ready} onFilterChange={navigate} assignVehicle={assignParam} />
      ) : tab === 'standby' ? (
        <StandbyVehicleTab q={search} search={searchControl} />
      ) : (
        // key remounts the register per tab so filters reset naturally.
        isTabKey(tab) && <AvailabilityRegister key={tab} tab={tab} view={view} q={search} search={searchControl} />
      )}
    </Page>
  );
}

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function ReplacementPoolPage() {
  return (
    <Suspense fallback={null}>
      <CombinedPageInner />
    </Suspense>
  );
}
