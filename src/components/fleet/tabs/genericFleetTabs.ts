import { fmtDate } from '@/lib/dateField';
import type { ColumnDef, GenericFleetTabConfig } from './genericFleetTypes';

type Stack = ColumnDef['stack'];
const date = (key: string, label: string, stack?: Stack): ColumnDef => ({ key, label, editable: true, type: 'date', format: fmtDate, stack });
const remarks = (stack?: Stack): ColumnDef => ({ key: 'remarks', label: 'Remarks', kind: 'long', editable: true, stack });
const plate = (key: string): ColumnDef => ({ key, label: 'Vehicle', kind: 'plate' });
const model = (stack?: Stack): ColumnDef => ({ key: 'model', label: 'Model', kind: 'long', stack });
const cce: ColumnDef = { key: 'cce', label: 'CCE', kind: 'cce', editable: true };

/**
 * The spreadsheet-style Fleet tabs rendered by <GenericFleetTab>, by tab id.
 * `stack` marks the lower-priority columns that fold under the first cell
 * below xl / 2xl (about four columns beside the plate at a 1024px viewport,
 * six at 1280px), keeping every register inside its card.
 */
export const GENERIC_FLEET_TABS: Record<string, GenericFleetTabConfig> = {
  'lta-inspection': {
    apiUrl: '/api/fleet/lta-inspections',
    queryKey: 'fleet-lta',
    module: 'lta',
    emptyTitle: 'No LTA inspections',
    columns: [
      plate('vehicleNumber'),
      model('xl'),
      { key: 'status', label: 'Status', editable: true },
      { key: 'daysLeft', label: 'Days left' },
      { key: 'svcDaysLeft', label: 'Servicing days' },
      { key: 'roadTaxExpiry', label: 'Road tax expiry', editable: true, stack: 'xl' },
      date('inspectionOpenDate', 'Inspection open'),
      remarks('xl'),
    ],
  },
  vep: {
    apiUrl: '/api/fleet/vep',
    queryKey: 'fleet-vep',
    module: 'vep',
    emptyTitle: 'No VEP data',
    columns: [
      plate('vehicleNumber'),
      { key: 'vepStatus', label: 'VEP status', editable: true },
      { key: 'tagStatus', label: 'Tag status', editable: true, stack: 'xl' },
      { key: 'jpjStatus', label: 'JPJ status', editable: true, stack: 'xl' },
      { key: 'needInstall', label: 'Need install', editable: true },
      date('paymentDate', 'Payment', '2xl'),
      date('expiryDate', 'Expiry'),
      { key: 'arrangeDate', label: 'Arrange date', editable: true },
      remarks('2xl'),
    ],
  },
  obu: {
    apiUrl: '/api/fleet/obu',
    queryKey: 'fleet-obu',
    module: 'obu',
    emptyTitle: 'No OBU data',
    createTitle: 'Create OBU record',
    createFields: [
      { key: 'vehicleNumber', label: 'Vehicle', required: true, placeholder: 'e.g. SNT9319B' },
      { key: 'obuLabel', label: 'OBU label' },
      { key: 'installDate', label: 'Install date', type: 'date' },
      { key: 'installedBy', label: 'Installed by' },
      { key: 'location', label: 'Location' },
      { key: 'sortStatus', label: 'Status' },
      { key: 'arrangeDate', label: 'Arrange date', type: 'date' },
      { key: 'cashCardReceived', label: 'Cash card received', type: 'date' },
    ],
    columns: [
      plate('vehicleNumber'),
      model('xl'),
      { key: 'obuLabel', label: 'OBU label', editable: true },
      date('installDate', 'Install date'),
      { key: 'installedBy', label: 'Installed by', editable: true, stack: 'xl' },
      { key: 'location', label: 'Location', kind: 'long', editable: true, stack: '2xl' },
      { key: 'sortStatus', label: 'Status', editable: true },
      date('arrangeDate', 'Arrange date'),
      date('cashCardReceived', 'Cash card received', '2xl'),
    ],
  },
  'car-track': {
    apiUrl: '/api/fleet/car-track',
    queryKey: 'fleet-cartrack',
    module: 'car-track',
    emptyTitle: 'No GPS tracker data',
    columns: [
      plate('vehicle'),
      { key: 'company', label: 'Company', kind: 'long', editable: true },
      date('contractEnd', 'Contract end'),
      { key: 'contractState', label: 'State', editable: true },
      { key: 'clientName', label: 'Client', kind: 'long', editable: true },
      remarks('xl'),
    ],
  },
  avp: {
    apiUrl: '/api/fleet/avp',
    queryKey: 'fleet-avp',
    module: 'avp',
    emptyTitle: 'No AVP data',
    columns: [
      plate('vehicle'),
      { key: 'customer', label: 'Customer', kind: 'long', editable: true },
      date('avpDue', 'AVP due'),
      { key: 'daysTodue', label: 'Days to due' },
      date('vetaInstall', 'VETA install', 'xl'),
      cce,
      { key: 'action', label: 'Action', kind: 'long', editable: true, stack: 'xl' },
      remarks('2xl'),
    ],
  },
  recalls: {
    apiUrl: '/api/fleet/recalls',
    queryKey: 'fleet-recalls',
    module: 'recalls',
    emptyTitle: 'No active recalls',
    columns: [
      plate('vehicleNo'),
      model('xl'),
      date('recallDate', 'Recall date'),
      { key: 'details', label: 'Details', kind: 'long', editable: true },
      cce,
      { key: 'appointmentBooked', label: 'Appointment', editable: true },
      remarks('xl'),
    ],
  },
  'cce-assignment': {
    apiUrl: '/api/fleet/cce-assignment',
    queryKey: 'fleet-cce',
    module: 'cce-assignment',
    emptyTitle: 'No CCE assignments',
    columns: [
      { key: 'sales', label: 'Sales', kind: 'long' },
      { key: 'cceCustomer', label: 'CCE', kind: 'cce', editable: true },
      { key: 'backupCce', label: 'Backup CCE', kind: 'cce', editable: true },
      { key: 'towingVendor', label: 'Towing vendor', kind: 'long', editable: true },
      { key: 'towPhone', label: 'Tow phone', editable: true },
      { key: 'transportCode', label: 'Transport $', editable: true, stack: 'xl' },
      { key: 'conditions', label: 'Conditions', kind: 'long', editable: true, stack: 'xl' },
    ],
  },
  'fmp-servicing': {
    apiUrl: '/api/fleet/fmp',
    queryKey: 'fleet-fmp',
    module: 'fmp',
    emptyTitle: 'No FMP data',
    columns: [
      plate('vehicleNo'),
      { key: 'customer', label: 'Customer', kind: 'long' },
      model('2xl'),
      { key: 'workshopFmp', label: 'Workshop FMP', kind: 'long', editable: true },
      { key: 'intervalMonths', label: 'Interval (months)', editable: true, type: 'number', stack: '2xl' },
      date('nextServiceDate', 'Next servicing'),
      cce,
      { key: 'cannotMiss', label: 'Cannot miss', editable: true, stack: 'xl' },
      remarks('2xl'),
    ],
  },
};
