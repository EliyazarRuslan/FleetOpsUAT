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
    noun: ['LTA inspection', 'LTA inspections'],
    emptyTitle: 'No LTA inspections yet',
    emptyDescription: 'This tab lists the inspections recorded on the LTA inspections page. Record one there and it shows here.',
    emptyLink: { href: '/lta-inspections', label: 'Open LTA inspections' },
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
    noun: ['VEP record', 'VEP records'],
    emptyTitle: 'No VEP records yet',
    emptyDescription: 'Malaysia VEP tag, payment and expiry tracking. The register is imported from the ops workbook by an administrator; nothing has been imported yet.',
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
    noun: ['OBU record', 'OBU records'],
    emptyTitle: 'No OBU records yet',
    emptyDescription: 'OBU installs come from the OBU sheet of the ops workbook (imported by an administrator), or add one here.',
    createTitle: 'Add OBU record',
    createFields: [
      // The OBU route needs the plate in the vehicles master, so pick it from the fleet.
      { key: 'vehicleNumber', label: 'Vehicle', required: true, type: 'lookup', lookup: 'plate', placeholder: 'Search plate' },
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
    noun: ['tracker contract', 'tracker contracts'],
    emptyTitle: 'No GPS tracker contracts yet',
    emptyDescription: 'Car Track GPS contracts per vehicle. The register is imported from the ops workbook by an administrator; nothing has been imported yet.',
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
    noun: ['AVP record', 'AVP records'],
    emptyTitle: 'No AVP records yet',
    emptyDescription: 'AVP due dates and VETA installs per vehicle. The register is imported from the ops workbook by an administrator; nothing has been imported yet.',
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
    noun: ['recall', 'recalls'],
    emptyTitle: 'No recall campaigns yet',
    emptyDescription: 'Manufacturer recall campaigns per vehicle. The register is imported from the ops workbook by an administrator; nothing has been imported yet.',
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
    noun: ['assignment', 'assignments'],
    emptyTitle: 'No CCE assignments yet',
    emptyDescription: 'Which CCE (and backup) looks after each salesperson’s customers. The table is imported from the ops workbook by an administrator.',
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
    noun: ['FMP record', 'FMP records'],
    emptyTitle: 'No FMP records yet',
    emptyDescription: 'Fleet maintenance programme workshops and next servicing dates. The register is imported from the ops workbook by an administrator; nothing has been imported yet.',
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
