'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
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
import { hasUnsavedChanges } from '@/hooks/useUnsavedGuard';
import MovementTabPanel from '@/components/fleet/tabs/MovementTabPanel';
import { useMovementLogMoved } from '@/components/fleet/tabs/useMovementLogMoved';
import { useFleetTabCounts } from '@/components/fleet/tabs/useFleetTabCounts';

/** The list/register tabs: one flat region under the tab band. */
function FleetTabPanel({ tab }: { tab: string }) {
  const generic = GENERIC_FLEET_TABS[tab];
  return (
    <div className="min-w-0">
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

  // Staged edits or unsaved view-layout (column) changes on the tab on screen.
  const tabIsDirty = () => hasUnsavedStagedEdits() || hasUnsavedChanges();
  // A tab switch waiting on the discard prompt; `fromUrl` = it came from a
  // ?tab= navigation (e.g. the top-bar search), so cancel puts the URL back.
  const [pendingTab, setPendingTab] = useState<{ id: string; fromUrl: boolean } | null>(null);

  // The ?tab= sync reacts to URL changes only; it reads the tab on screen
  // through this ref so a tab-button switch (state first, URL after) never
  // looks like a pending URL switch.
  const activeTabRef = useRef(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Restore the last tab after a remount (e.g. leaving for Data Load and
  // coming back) — sessionStorage can't be read during SSR/hydration, so this
  // runs post-mount. Also keeps ?tab= deep links working within the page. A
  // same-path navigation (/fleet?tab=…&q=…) would unmount a tab holding
  // unsaved edits, so it asks first. Only a changed ?tab= value counts.
  const seenTabParamRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (seenTabParamRef.current === tabParam) return;
    seenTabParamRef.current = tabParam;
    const resolved = resolveFleetTab(tabParam, readSavedFleetTab());
    if (resolved === activeTabRef.current) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe sessionStorage restore + ?tab= sync; runs once per changed ?tab= value
    if (tabIsDirty()) setPendingTab({ id: resolved, fromUrl: true });
    else setActiveTab(resolved);
  }, [tabParam]);

  const { hiddenTabIds } = useMovementLogMoved();
  // Empty registers (VEP, AVP, Recalls…) leave the tab bar until they get rows.
  const tabCounts = useFleetTabCounts();
  const tabItems = fleetTabItems([...hiddenTabIds, ...emptyRegisterTabIds(tabCounts, activeTab)]);

  // Switching tabs unmounts the active tab, which would silently drop staged
  // edits or unsaved view-layout changes — confirm once first.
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
    if (tabIsDirty()) setPendingTab({ id, fromUrl: false });
    else switchTab(id);
  };
  const confirmPending = () => {
    if (pendingTab?.fromUrl) {
      // The URL already names the tab (and may carry ?q=): switch in place.
      setActiveTab(pendingTab.id);
      saveFleetTab(pendingTab.id);
    } else if (pendingTab) {
      switchTab(pendingTab.id);
    }
    setPendingTab(null);
  };
  const cancelPending = () => {
    // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- same-route URL restore, not a redirect: the user kept unsaved edits, so the URL goes back to the tab still on screen
    if (pendingTab?.fromUrl) router.replace(`/fleet?tab=${activeTab}`, { scroll: false });
    setPendingTab(null);
  };

  return (
    <Page layout="flat">
      <PageHeader
        title="Fleet"
        description="Vehicles, inspections, servicing and compliance across the fleet."
      />
      <div className="flat-band fleet-tabs-band">
        <Tabs items={tabItems} value={activeTab} onChange={handleTabChange} ariaLabel="Fleet sections" />
      </div>
      {activeTab === 'overdue-summary' ? <FleetDashboard /> : <FleetTabPanel tab={activeTab} />}
      <ConfirmDialog
        open={pendingTab !== null}
        onClose={cancelPending}
        onConfirm={confirmPending}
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
