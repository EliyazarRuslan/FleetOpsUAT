'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import PageHeader from '@/components/ui/PageHeader';
import FleetTabBar from '@/components/fleet/tabs/FleetTabBar';
import {
  DEFAULT_FLEET_TAB,
  isFleetTabId,
  readSavedFleetTab,
  resolveFleetTab,
  saveFleetTab,
} from '@/components/fleet/tabs/tabPersistence';
import FleetListingTab from '@/components/fleet/tabs/FleetListingTab';
import { FLEET_LISTING_TABLE_ID } from '@/components/fleet/tabs/fleetListing.columns';
// LtaInspectionTab replaced by GenericFleetTab with inline editing
import GenericFleetTab from '@/components/fleet/tabs/GenericFleetTab';
import VehicleMovementHistoryTab from '@/components/fleet/tabs/VehicleMovementHistoryTab';
import FleetDashboard from '@/components/fleet/dashboard/FleetDashboard';
import { fmtDate } from '@/lib/dateField';
import { hasUnsavedStagedEdits } from '@/hooks/useStagedEdits';
import { hasUnsavedChanges, UNSAVED_CHANGES_MESSAGE } from '@/hooks/useUnsavedGuard';

function FleetPageInner() {
  const router = useRouter();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');
  // Top-bar search deep link (/fleet?tab=fleet-listing&q=PLATE). The listing
  // tabs reseed their search box in place, keeping any staged edits.
  const searchSeed = (searchParams.get('q') ?? '').trim().slice(0, 64);
  // Honor ?tab= deep links (dashboard KPI cards + worklist "View all") on entry.
  const [activeTab, setActiveTab] = useState(() =>
    isFleetTabId(tabParam) ? tabParam : DEFAULT_FLEET_TAB,
  );

  // The ?tab= sync below reacts to URL changes only; it reads the tab on
  // screen through this ref so a tab-button switch (which updates state
  // before the URL) never looks like a pending URL switch.
  const activeTabRef = useRef(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Restore the last tab after a remount (e.g. leaving for Data Load and
  // coming back) — sessionStorage can't be read during SSR/hydration, so this
  // runs post-mount. Also keeps ?tab= deep links working within the page.
  // A same-path navigation (the top-bar search's /fleet?tab=…&q=…) would
  // unmount a tab holding unsaved edits, so ask first; on cancel keep the tab
  // and put its URL back.
  // Only a changed ?tab= value is a navigation (not a re-run for any other reason).
  const seenTabParamRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (seenTabParamRef.current === tabParam) return;
    seenTabParamRef.current = tabParam;
    const current = activeTabRef.current;
    const resolved = resolveFleetTab(tabParam, readSavedFleetTab());
    if (resolved === current) return;
    if ((hasUnsavedStagedEdits() || hasUnsavedChanges()) && !window.confirm(UNSAVED_CHANGES_MESSAGE)) {
      // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- same-route URL restore, not a redirect: the user cancelled a ?tab= navigation to keep unsaved edits, so the URL is put back to the tab still on screen; depends on client-only unsaved-edit state and window.confirm
      router.replace(`/fleet?tab=${current}`, { scroll: false });
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe sessionStorage restore + ?tab= sync; no-op when already on the resolved tab
    setActiveTab(resolved);
  }, [tabParam, router]);

  // Switching tabs unmounts the active tab, which would silently drop staged
  // edits or unsaved view-layout (column) changes — confirm once first.
  const handleTabChange = (id: string) => {
    if (id === activeTab) return;
    if ((hasUnsavedStagedEdits() || hasUnsavedChanges()) && !window.confirm('You have unsaved changes. Switch tab without saving?')) {
      return;
    }
    setActiveTab(id);
    saveFleetTab(id);
    // App Router must own ?tab= — history.replaceState leaves useSearchParams
    // stale, so deep links / remounts can restore the previous query over the
    // saved tab (same pattern as accidents / replacements).
    router.replace(`/fleet?tab=${id}`, { scroll: false });
  };

  return (
    <div className="page-container-fluid animate-fade-in">
      <PageHeader
        eyebrow="Fleet"
        title="Vehicle Fleet"
        description="Manage vehicles, inspections, servicing, and compliance across your fleet."
      />

      <div className="pb-3">
        <FleetTabBar activeTab={activeTab} onTabChange={handleTabChange} />
      </div>

      <div className="card overflow-hidden p-0">
        {activeTab === 'fleet-listing' && <FleetListingTab excludeCustomer="IDLE" initialSearch={searchSeed} />}
        {activeTab === 'idle-vehicle' && <FleetListingTab customerFilter="IDLE" dispatchMode="idle" initialSearch={searchSeed} />}
        {activeTab === 'cce-fleet-listing' && <FleetListingTab viewsTableId={FLEET_LISTING_TABLE_ID} />}
        {activeTab === 'lta-inspection' && (
          <GenericFleetTab
            apiUrl="/api/fleet/lta-inspections"
            queryKey="fleet-lta"
            module="lta"
            emptyTitle="No LTA inspections"
            columns={[
              { key: 'vehicleNumber', label: 'Vehicle' },
              { key: 'model', label: 'Model' },
              { key: 'status', label: 'Status', editable: true },
              { key: 'daysLeft', label: 'Days Left' },
              { key: 'svcDaysLeft', label: 'SVC Days' },
              { key: 'roadTaxExpiry', label: 'Road Tax Expiry', editable: true },
              { key: 'inspectionOpenDate', label: 'Inspection OpenDate', editable: true, type: 'date', format: fmtDate },
              { key: 'remarks', label: 'Remarks', editable: true },
            ]}
          />
        )}
        {activeTab === 'vep' && (
          <GenericFleetTab
            apiUrl="/api/fleet/vep"
            queryKey="fleet-vep"
            module="vep"
            emptyTitle="No VEP data"
            columns={[
              { key: 'vehicleNumber', label: 'Vehicle' },
              { key: 'vepStatus', label: 'VEP Status', editable: true },
              { key: 'tagStatus', label: 'Tag Status', editable: true },
              { key: 'jpjStatus', label: 'JPJ Status', editable: true },
              { key: 'needInstall', label: 'Need Install', editable: true },
              { key: 'paymentDate', label: 'Payment', editable: true, type: 'date', format: fmtDate },
              { key: 'expiryDate', label: 'Expiry', editable: true, type: 'date', format: fmtDate },
              { key: 'arrangeDate', label: 'Arrange Date', editable: true },
              { key: 'remarks', label: 'Remarks', editable: true },
            ]}
          />
        )}
        {activeTab === 'obu' && (
          <GenericFleetTab
            apiUrl="/api/fleet/obu"
            queryKey="fleet-obu"
            module="obu"
            emptyTitle="No OBU data"
            createTitle="Create OBU Record"
            createFields={[
              { key: 'vehicleNumber', label: 'Vehicle', required: true, placeholder: 'e.g. SNT9319B' },
              { key: 'obuLabel', label: 'OBU Label' },
              { key: 'installDate', label: 'Install Date', type: 'date' },
              { key: 'installedBy', label: 'Installed By' },
              { key: 'location', label: 'Location' },
              { key: 'sortStatus', label: 'Status' },
              { key: 'arrangeDate', label: 'Arrange Date', type: 'date' },
              { key: 'cashCardReceived', label: 'Cash Card Received', type: 'date' },
            ]}
            columns={[
              { key: 'vehicleNumber', label: 'Vehicle' },
              { key: 'model', label: 'Model' },
              { key: 'obuLabel', label: 'OBU Label', editable: true },
              { key: 'installDate', label: 'Install Date', editable: true, type: 'date', format: fmtDate },
              { key: 'installedBy', label: 'Installed By', editable: true },
              { key: 'location', label: 'Location', editable: true },
              { key: 'sortStatus', label: 'Status', editable: true },
              { key: 'arrangeDate', label: 'Arrange Date', editable: true, type: 'date', format: fmtDate },
              { key: 'cashCardReceived', label: 'Cash Card Received', editable: true, type: 'date', format: fmtDate },
            ]}
          />
        )}
        {activeTab === 'car-track' && (
          <GenericFleetTab
            apiUrl="/api/fleet/car-track"
            queryKey="fleet-cartrack"
            module="car-track"
            emptyTitle="No GPS tracker data"
            columns={[
              { key: 'vehicle', label: 'Vehicle' },
              { key: 'company', label: 'Company', editable: true },
              { key: 'contractEnd', label: 'Contract End', editable: true, type: 'date', format: fmtDate },
              { key: 'contractState', label: 'State', editable: true },
              { key: 'clientName', label: 'Client', editable: true },
              { key: 'remarks', label: 'Remarks', editable: true },
            ]}
          />
        )}
        {activeTab === 'avp' && (
          <GenericFleetTab
            apiUrl="/api/fleet/avp"
            queryKey="fleet-avp"
            module="avp"
            emptyTitle="No AVP data"
            columns={[
              { key: 'vehicle', label: 'Vehicle' },
              { key: 'customer', label: 'Customer', editable: true },
              { key: 'avpDue', label: 'AVP Due', editable: true, type: 'date', format: fmtDate },
              { key: 'daysTodue', label: 'Days to Due' },
              { key: 'vetaInstall', label: 'VETA Install', editable: true, type: 'date', format: fmtDate },
              { key: 'cce', label: 'CCE', editable: true },
              { key: 'action', label: 'Action', editable: true },
              { key: 'remarks', label: 'Remarks', editable: true },
            ]}
          />
        )}
        {activeTab === 'recalls' && (
          <GenericFleetTab
            apiUrl="/api/fleet/recalls"
            queryKey="fleet-recalls"
            module="recalls"
            emptyTitle="No active recalls"
            columns={[
              { key: 'vehicleNo', label: 'Vehicle' },
              { key: 'model', label: 'Model' },
              { key: 'recallDate', label: 'Recall Date', editable: true, type: 'date', format: fmtDate },
              { key: 'details', label: 'Details', editable: true },
              { key: 'cce', label: 'CCE', editable: true },
              { key: 'appointmentBooked', label: 'Appointment', editable: true },
              { key: 'remarks', label: 'Remarks', editable: true },
            ]}
          />
        )}
        {activeTab === 'cce-assignment' && (
          <GenericFleetTab
            apiUrl="/api/fleet/cce-assignment"
            queryKey="fleet-cce"
            module="cce-assignment"
            emptyTitle="No CCE assignments"
            columns={[
              { key: 'sales', label: 'Sales' },
              { key: 'cceCustomer', label: 'CCE', editable: true },
              { key: 'backupCce', label: 'Backup CCE', editable: true },
              { key: 'towingVendor', label: 'Towing Vendor', editable: true },
              { key: 'towPhone', label: 'Tow Phone', editable: true },
              { key: 'transportCode', label: 'Transport $', editable: true },
              { key: 'conditions', label: 'Conditions', editable: true },
            ]}
          />
        )}
        {activeTab === 'fmp-servicing' && (
          <GenericFleetTab
            apiUrl="/api/fleet/fmp"
            queryKey="fleet-fmp"
            module="fmp"
            emptyTitle="No FMP data"
            columns={[
              { key: 'vehicleNo', label: 'Vehicle' },
              { key: 'customer', label: 'Customer' },
              { key: 'model', label: 'Model' },
              { key: 'workshopFmp', label: 'Workshop FMP', editable: true },
              { key: 'intervalMonths', label: 'Interval (Mo)', editable: true, type: 'number' },
              { key: 'nextServiceDate', label: 'Next SVC', editable: true, type: 'date', format: fmtDate },
              { key: 'cce', label: 'CCE', editable: true },
              { key: 'cannotMiss', label: 'Cannot Miss', editable: true },
              { key: 'remarks', label: 'Remarks', editable: true },
            ]}
          />
        )}
        {activeTab === 'movement-history' && <VehicleMovementHistoryTab />}
        {activeTab === 'overdue-summary' && <FleetDashboard />}
      </div>
    </div>
  );
}

export default function FleetPage() {
  return (
    <Suspense fallback={null}>
      <FleetPageInner />
    </Suspense>
  );
}
