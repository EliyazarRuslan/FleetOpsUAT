'use client';

import { useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import FleetTabBar from '@/components/fleet/tabs/FleetTabBar';
import FleetListingTab from '@/components/fleet/tabs/FleetListingTab';
// LtaInspectionTab replaced by GenericFleetTab with inline editing
import GenericFleetTab from '@/components/fleet/tabs/GenericFleetTab';
import FleetDashboard from '@/components/fleet/dashboard/FleetDashboard';

export default function FleetPage() {
  const [activeTab, setActiveTab] = useState('overdue-summary');

  return (
    <div className="space-y-3 animate-fade-in">

      <FleetTabBar activeTab={activeTab} onTabChange={setActiveTab} />

      <div className="card overflow-hidden p-0">
        {activeTab === 'fleet-listing' && <FleetListingTab />}
        {activeTab === 'lta-inspection' && (
          <GenericFleetTab
            apiUrl="/api/fleet/lta-inspections"
            queryKey="fleet-lta"
            emptyTitle="No LTA inspections"
            columns={[
              { key: 'vehicleNumber', label: 'Vehicle' },
              { key: 'model', label: 'Model' },
              { key: 'status', label: 'Status', editable: true },
              { key: 'daysLeft', label: 'Days Left' },
              { key: 'svcDaysLeft', label: 'SVC Days' },
              { key: 'roadTaxExpiry', label: 'Road Tax Expiry', editable: true },
              { key: 'remarks', label: 'Remarks', editable: true },
            ]}
          />
        )}
        {activeTab === 'accidents' && (
          <GenericFleetTab
            apiUrl="/api/fleet/accidents"
            queryKey="fleet-accidents"
            emptyTitle="No accident cases"
            emptyDescription="No active accident backlog."
            columns={[
              { key: 'vehicleNumber', label: 'Vehicle' },
              { key: 'accidentNo', label: 'MX Acc No' },
              { key: 'cce', label: 'CCE', editable: true },
              { key: 'claimType', label: 'Claim', editable: true },
              { key: 'workshop', label: 'Workshop', editable: true },
              { key: 'daysInWs', label: 'Days in WS' },
              { key: 'estReady', label: 'Est Ready', editable: true },
              { key: 'description', label: 'Description', editable: true },
              { key: 'remarks', label: 'Remarks', editable: true },
              { key: 'mxStatus', label: 'MX Status', editable: true },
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
              { key: 'jpjStatus', label: 'JPJ Status', editable: true },
              { key: 'needInstall', label: 'Need Install', editable: true },
              { key: 'status', label: 'Status', editable: true },
              { key: 'arrangeDate', label: 'Arrange Date', editable: true },
              { key: 'remarks', label: 'Remarks', editable: true },
            ]}
          />
        )}
        {activeTab === 'obu' && (
          <GenericFleetTab
            apiUrl="/api/fleet/obu"
            queryKey="fleet-obu"
            emptyTitle="No OBU data"
            columns={[
              { key: 'vehicleNumber', label: 'Vehicle' },
              { key: 'model', label: 'Model' },
              { key: 'obuLabel', label: 'OBU Label', editable: true },
              { key: 'installDate', label: 'Install Date', editable: true },
              { key: 'installedBy', label: 'Installed By', editable: true },
              { key: 'location', label: 'Location', editable: true },
              { key: 'sortStatus', label: 'Sort Status', editable: true },
              { key: 'arrangeDate', label: 'Arrange Date', editable: true },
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
              { key: 'type', label: 'Type', editable: true },
              { key: 'status', label: 'Status', editable: true },
              { key: 'vepStatus', label: 'VEP Status', editable: true },
              { key: 'paymentDate', label: 'Payment', editable: true },
              { key: 'expiryDate', label: 'Expiry', editable: true },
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
              { key: 'remoteKey', label: 'Remote Key', editable: true },
              { key: 'manualKey', label: 'Manual Key', editable: true },
              { key: 'digitalKey', label: 'Digital Key', editable: true },
              { key: 'missingKey', label: 'Missing', editable: true },
              { key: 'remarks', label: 'Remarks', editable: true },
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
              { key: 'company', label: 'Company', editable: true },
              { key: 'contractEnd', label: 'Contract End', editable: true },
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
            emptyTitle="No AVP data"
            columns={[
              { key: 'vehicle', label: 'Vehicle' },
              { key: 'customer', label: 'Customer', editable: true },
              { key: 'avpDue', label: 'AVP Due', editable: true },
              { key: 'daysTodue', label: 'Days to Due' },
              { key: 'vetaInstall', label: 'VETA Install', editable: true },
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
            emptyTitle="No active recalls"
            columns={[
              { key: 'vehicleNo', label: 'Vehicle' },
              { key: 'model', label: 'Model' },
              { key: 'recallDate', label: 'Recall Date', editable: true },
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
            emptyTitle="No FMP data"
            columns={[
              { key: 'vehicleNo', label: 'Vehicle' },
              { key: 'customer', label: 'Customer' },
              { key: 'model', label: 'Model' },
              { key: 'workshopFmp', label: 'Workshop FMP', editable: true },
              { key: 'intervalMonths', label: 'Interval (Mo)', editable: true, type: 'number' },
              { key: 'nextServiceDate', label: 'Next SVC', editable: true },
              { key: 'cce', label: 'CCE', editable: true },
              { key: 'cannotMiss', label: 'Cannot Miss', editable: true },
              { key: 'remarks', label: 'Remarks', editable: true },
            ]}
          />
        )}
        {activeTab === 'overdue-summary' && <FleetDashboard />}
      </div>
    </div>
  );
}
