'use client';

import { useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import FleetTabBar from '@/components/fleet/tabs/FleetTabBar';
import FleetListingTab from '@/components/fleet/tabs/FleetListingTab';
import LtaInspectionTab from '@/components/fleet/tabs/LtaInspectionTab';
import GenericFleetTab from '@/components/fleet/tabs/GenericFleetTab';

export default function FleetPage() {
  const [activeTab, setActiveTab] = useState('fleet-listing');

  return (
    <div className="space-y-3 animate-fade-in">
      <PageHeader eyebrow="Fleet" title="Fleet Management" description="1,579 vehicles • 12 sub-modules from CCE Fleet Listing" />

      <FleetTabBar activeTab={activeTab} onTabChange={setActiveTab} />

      <div className="card overflow-hidden p-0">
        {activeTab === 'fleet-listing' && <FleetListingTab />}
        {activeTab === 'lta-inspection' && <LtaInspectionTab />}
        {activeTab === 'accidents' && (
          <GenericFleetTab
            apiUrl="/api/fleet/accidents"
            queryKey="fleet-accidents"
            emptyTitle="No accident cases"
            emptyDescription="No active accident backlog."
            columns={[
              { key: 'vehicleNumber', label: 'Vehicle' },
              { key: 'accidentNo', label: 'MX Acc No' },
              { key: 'cce', label: 'CCE' },
              { key: 'claimType', label: 'Claim' },
              { key: 'workshop', label: 'Workshop' },
              { key: 'daysInWs', label: 'Days in WS' },
              { key: 'estReady', label: 'Est Ready' },
              { key: 'description', label: 'Description' },
            ]}
          />
        )}
        {activeTab === 'vep' && (
          <GenericFleetTab
            apiUrl="/api/fleet/vep"
            queryKey="fleet-vep"
            emptyTitle="No VEP data"
            columns={[
              { key: 'vehicleNumber', label: 'Vehicle' },
              { key: 'jpjStatus', label: 'JPJ Status' },
              { key: 'needInstall', label: 'Need Install' },
              { key: 'status', label: 'Status' },
              { key: 'arrangeDate', label: 'Arrange Date' },
              { key: 'remarks', label: 'Remarks' },
            ]}
          />
        )}
        {activeTab === 'obu' && (
          <GenericFleetTab
            apiUrl="/api/fleet/obu"
            queryKey="fleet-obu"
            emptyTitle="No OBU data"
            columns={[
              { key: 'vehicle', label: 'Vehicle' },
              { key: 'model', label: 'Model' },
              { key: 'obuLabel', label: 'OBU Label' },
              { key: 'installDate', label: 'Install Date' },
              { key: 'installedBy', label: 'Installed By' },
              { key: 'location', label: 'Location' },
            ]}
          />
        )}
        {activeTab === 'my-vep' && (
          <GenericFleetTab
            apiUrl="/api/fleet/my-vep"
            queryKey="fleet-my-vep"
            emptyTitle="No Malaysia VEP data"
            columns={[
              { key: 'vehicleNo', label: 'Vehicle' },
              { key: 'type', label: 'Type' },
              { key: 'status', label: 'Status' },
              { key: 'vepStatus', label: 'VEP Status' },
              { key: 'paymentDate', label: 'Payment' },
              { key: 'expiryDate', label: 'Expiry' },
            ]}
          />
        )}
        {activeTab === 'vehicle-keys' && (
          <GenericFleetTab
            apiUrl="/api/fleet/vehicle-keys"
            queryKey="fleet-keys"
            emptyTitle="No key data"
            columns={[
              { key: 'vehicle', label: 'Vehicle' },
              { key: 'customer', label: 'Customer' },
              { key: 'remoteKey', label: 'Remote Key' },
              { key: 'manualKey', label: 'Manual Key' },
              { key: 'digitalKey', label: 'Digital Key' },
              { key: 'missingKey', label: 'Missing' },
              { key: 'status', label: 'Status' },
            ]}
          />
        )}
        {activeTab === 'car-track' && (
          <GenericFleetTab
            apiUrl="/api/fleet/car-track"
            queryKey="fleet-cartrack"
            emptyTitle="No GPS tracker data"
            columns={[
              { key: 'vehicle', label: 'Vehicle' },
              { key: 'company', label: 'Company' },
              { key: 'contractEnd', label: 'Contract End' },
              { key: 'contractState', label: 'State' },
              { key: 'clientName', label: 'Client' },
            ]}
          />
        )}
        {activeTab === 'avp' && (
          <GenericFleetTab
            apiUrl="/api/fleet/avp"
            queryKey="fleet-avp"
            emptyTitle="No AVP data"
            columns={[
              { key: 'vehicle', label: 'Vehicle' },
              { key: 'customer', label: 'Customer' },
              { key: 'avpDue', label: 'AVP Due' },
              { key: 'daysTodue', label: 'Days to Due' },
              { key: 'vetaInstall', label: 'VETA Install' },
              { key: 'cce', label: 'CCE' },
              { key: 'action', label: 'Action' },
            ]}
          />
        )}
        {activeTab === 'recalls' && (
          <GenericFleetTab
            apiUrl="/api/fleet/recalls"
            queryKey="fleet-recalls"
            emptyTitle="No active recalls"
            columns={[
              { key: 'vehicleNo', label: 'Vehicle' },
              { key: 'model', label: 'Model' },
              { key: 'recallDate', label: 'Recall Date' },
              { key: 'details', label: 'Details' },
              { key: 'cce', label: 'CCE' },
              { key: 'appointmentBooked', label: 'Appointment' },
            ]}
          />
        )}
        {activeTab === 'cce-assignment' && (
          <GenericFleetTab
            apiUrl="/api/fleet/cce-assignment"
            queryKey="fleet-cce"
            emptyTitle="No CCE assignments"
            columns={[
              { key: 'sales', label: 'Sales' },
              { key: 'cceCustomer', label: 'CCE' },
              { key: 'backupCce', label: 'Backup CCE' },
              { key: 'towingVendor', label: 'Towing Vendor' },
              { key: 'towPhone', label: 'Tow Phone' },
              { key: 'transportCode', label: 'Transport $' },
              { key: 'conditions', label: 'Conditions' },
            ]}
          />
        )}
        {activeTab === 'fmp-servicing' && (
          <GenericFleetTab
            apiUrl="/api/fleet/fmp"
            queryKey="fleet-fmp"
            emptyTitle="No FMP data"
            columns={[
              { key: 'vehicleNo', label: 'Vehicle' },
              { key: 'customer', label: 'Customer' },
              { key: 'model', label: 'Model' },
              { key: 'workshopFmp', label: 'Workshop FMP' },
              { key: 'intervalMonths', label: 'Interval (Mo)' },
              { key: 'nextServiceDate', label: 'Next SVC' },
              { key: 'cce', label: 'CCE' },
              { key: 'cannotMiss', label: 'Cannot Miss' },
            ]}
          />
        )}
        {activeTab === 'overdue-summary' && (
          <div className="p-6 text-center">
            <p className="text-sm font-semibold text-charcoal">OverDue Summary Dashboard</p>
            <p className="mt-2 text-xs text-neutral-500">Fleet age distribution, CCE backlog %, servicing GGOB status, Pitstop pipeline. Coming soon with charts.</p>
            <a href="/analytics" className="mt-4 inline-block rounded-lg bg-charcoal px-4 py-2 text-xs font-medium text-white hover:bg-neutral-800">View Analytics →</a>
          </div>
        )}
      </div>
    </div>
  );
}
