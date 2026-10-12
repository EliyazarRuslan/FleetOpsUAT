'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Tabs from '@/components/ui/tabs';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { emptyRegisterTabIds, fleetTabItems } from '@/components/fleet/tabs/TabConfig';
import {
  DEFAULT_FLEET_TAB,
  canonicalFleetTab,
  readSavedFleetTab,
  resolveFleetTab,
  saveFleetTab,
} from '@/components/fleet/tabs/tabPersistence';
import FleetListingTab from '@/components/fleet/tabs/FleetListingTab';
import GenericFleetTab from '@/components/fleet/tabs/GenericFleetTab';
import { GENERIC_FLEET_TABS } from '@/components/fleet/tabs/genericFleetTabs';
import FleetDashboard from '@/components/fleet/dashboard/FleetDashboard';
import { hasUnsavedStagedEdits } from '@/hooks/useStagedEdits';
import MovementTabPanel from '@/components/fleet/tabs/MovementTabPanel';
import { useMovementLogMoved } from '@/components/fleet/tabs/useMovementLogMoved';
import { useFleetTabCounts } from '@/components/fleet/tabs/useFleetTabCounts';

/** The list/register tabs, framed in one card. */
function FleetTabPanel({ tab }: { tab: string }) {
  const generic = GENERIC_FLEET_TABS[tab];
  return (
    <div className="card overflow-hidden p-0">
      {/* Active fleet listing was merged in: ?tab=fleet-listing lands here with "Assigned only" on. */}
      {tab === 'cce-fleet-listing' && <FleetListingTab key="cce" variant="cce" />}
      {tab === 'idle-vehicle' && <FleetListingTab key="idle" variant="idle" />}
      {/* key: each register keeps its own search/sort/page state, as before. */}
      {generic && <GenericFleetTab key={tab} tabId={tab} {...generic} />}
      {tab === 'movement-history' && <MovementTabPanel />}
    </div>
  );
}

function FleetPageInner() {
  const router = useRouter();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');
  // Honor ?tab= deep links (dashboard KPI cards + worklist "View all") on entry;
  // retired ids (fleet-listing) resolve to the tab that now shows them.
  const [activeTab, setActiveTab] = useState(() => canonicalFleetTab(tabParam) ?? DEFAULT_FLEET_TAB);

  // Restore the last tab after a remount (e.g. leaving for Data Load and
  // coming back) — sessionStorage can't be read during SSR/hydration, so this
  // runs post-mount. Also keeps ?tab= deep links working within the page.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe sessionStorage restore + ?tab= sync; no-op when already on the resolved tab
    setActiveTab((current) => {
      const resolved = resolveFleetTab(tabParam, readSavedFleetTab());
      return resolved === current ? current : resolved;
    });
  }, [tabParam]);

  const { hiddenTabIds } = useMovementLogMoved();
  // Empty registers (VEP, AVP, Recalls…) leave the tab bar until they get rows.
  const tabCounts = useFleetTabCounts();
  const tabItems = fleetTabItems([...hiddenTabIds, ...emptyRegisterTabIds(tabCounts, activeTab)]);

  // Switching tabs unmounts the active tab, which would silently drop staged
  // edits — confirm first when the current tab has unsaved changes.
  const [pendingTab, setPendingTab] = useState<string | null>(null);
  const switchTab = (id: string) => {
    setActiveTab(id);
    saveFleetTab(id);
    // App Router must own ?tab= — history.replaceState leaves useSearchParams
    // stale, so deep links / remounts can restore the previous query over the
    // saved tab (same pattern as accidents / replacements).
    router.replace(`/fleet?tab=${id}`, { scroll: false });
  };
  const handleTabChange = (id: string) => {
    if (id === activeTab) return;
    if (hasUnsavedStagedEdits()) setPendingTab(id);
    else switchTab(id);
  };

  return (
    <Page>
      <PageHeader
        title="Fleet"
        description="Vehicles, inspections, servicing and compliance across the fleet."
      />
      <Tabs items={tabItems} value={activeTab} onChange={handleTabChange} ariaLabel="Fleet sections" />
      {activeTab === 'overdue-summary' ? <FleetDashboard /> : <FleetTabPanel tab={activeTab} />}
      <ConfirmDialog
        open={pendingTab !== null}
        onClose={() => setPendingTab(null)}
        onConfirm={() => { if (pendingTab) switchTab(pendingTab); setPendingTab(null); }}
        variant="warning"
        title="Switch tab without saving?"
        description="You have unsaved changes on this tab. They will be discarded."
        confirmLabel="Discard and switch"
      />
    </Page>
  );
}

export default function FleetPage() {
  return (
    <Suspense fallback={null}>
      <FleetPageInner />
    </Suspense>
  );
}
