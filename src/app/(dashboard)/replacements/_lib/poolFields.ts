import type { CreateFieldDef } from '@/components/fleet/createFields';
import { POOL_STATUS_OPTIONS, statusDisplay } from '@/components/vehicle-availability/statusVocabulary';

/** "+ New vehicle" fields — POST /api/fleet/replacements contract. */
export const POOL_CREATE_FIELDS: CreateFieldDef[] = [
  { key: 'vehicle', label: 'Vehicle No', required: true },
  { key: 'makeModel', label: 'Make & model' },
  { key: 'colour', label: 'Colour' },
  { key: 'status', label: 'Status', type: 'select', options: POOL_STATUS_OPTIONS.map((s) => ({ value: s, label: statusDisplay(s) })) },
  { key: 'ownership', label: 'Ownership' },
  { key: 'location', label: 'Location' },
  { key: 'carParkLocation', label: 'Car park location' },
  { key: 'mileage', label: 'Mileage', type: 'number', unit: 'km' },
  { key: 'customer', label: 'Customer', type: 'lookup', lookup: 'customer', allowFreeText: true },
  { key: 'le', label: 'LE' },
  { key: 'remarks', label: 'Remarks' },
];
