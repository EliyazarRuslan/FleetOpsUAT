import type { CreateFieldDef } from '@/components/fleet/createFields';
import { STATUS_OPTIONS, statusDisplay } from './statusVocabulary';

/** "+ New vehicle" fields — POST /api/vehicle-availability contract. */
export const AVAILABILITY_CREATE_FIELDS: CreateFieldDef[] = [
  { key: 'vehicleNo', label: 'Vehicle No', required: true },
  {
    key: 'sourceTab',
    label: 'Register tab',
    type: 'select',
    options: [
      { value: 'AVAILABLE', label: 'Available / ST / TD / Workshop' },
      { value: 'CLOSE_RENTAL', label: 'Close rental' },
      { value: 'LOUST', label: 'LOUST' },
      { value: 'LONG_TERM', label: 'Long term' },
    ],
  },
  { key: 'makeModel', label: 'Make & model' },
  { key: 'colour', label: 'Colour' },
  { key: 'status', label: 'Status', type: 'select', noDefault: true, options: STATUS_OPTIONS.map((s) => ({ value: s, label: statusDisplay(s) })) },
  { key: 'ownership', label: 'Ownership' },
  { key: 'location', label: 'Location' },
  { key: 'customer', label: 'Customer', type: 'lookup', lookup: 'customer', allowFreeText: true },
  { key: 'company', label: 'Company' },
  { key: 'sales', label: 'Sales', type: 'lookup', lookup: 'salesperson', allowFreeText: true },
  { key: 'mileage', label: 'Mileage', unit: 'km' },
  { key: 'remarks', label: 'Remarks' },
];
