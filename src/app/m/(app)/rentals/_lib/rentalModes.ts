import type { SectionStatus } from '@/components/mobile/kit/sectionState';

export type RentalMode = 'check-out' | 'check-in';

/**
 * Hand-out vs receive-back, in words that cannot be confused. The route
 * names (check-out / check-in) and endpoints are unchanged.
 */
export const RENTAL_MODE = {
  'check-out': {
    title: 'Hand out',
    action: 'Hand out to customer',
    direction: 'Vehicle leaves with the customer',
    banner: 'Handing OUT — the customer is taking this vehicle',
    bannerDetail: 'Record its condition before it leaves.',
    confirmPrompt: 'Ask the customer to check the vehicle with you before they drive off.',
    submitLabel: 'Confirm hand-out',
    endpoint: '/api/mobile/rentals/check-out',
  },
  'check-in': {
    title: 'Receive back',
    action: 'Receive back from customer',
    direction: 'Vehicle returns from the customer',
    banner: 'Receiving BACK — the customer is returning this vehicle',
    bannerDetail: 'Record its condition as it comes back.',
    confirmPrompt: 'Ask the customer to check the vehicle with you before they leave.',
    submitLabel: 'Confirm return',
    endpoint: '/api/mobile/rentals/check-in',
  },
} as const;

export const FUEL_LEVEL_OPTIONS = [
  { label: 'Full', value: 'FULL' },
  { label: '3/4', value: '3/4' },
  { label: '1/2', value: '1/2' },
  { label: '1/4', value: '1/4' },
  { label: 'Empty', value: 'EMPTY' },
];

export const CHECKLIST_ITEMS = [
  { key: 'tyres' as const, label: 'Tyres' },
  { key: 'body' as const, label: 'Body / paint' },
  { key: 'interior' as const, label: 'Interior' },
  { key: 'fuelCap' as const, label: 'Fuel cap' },
  { key: 'spare' as const, label: 'Spare tyre' },
  { key: 'docs' as const, label: 'Documents' },
];

export type ChecklistKey = (typeof CHECKLIST_ITEMS)[number]['key'];
export type ChecklistState = Record<ChecklistKey, boolean>;

/** Nothing is pre-ticked: an item counts only once the CCR ticks it. */
export const EMPTY_CHECKLIST: ChecklistState = {
  tyres: false,
  body: false,
  interior: false,
  fuelCap: false,
  spare: false,
  docs: false,
};

export function checklistCount(c: ChecklistState): { ticked: number; total: number } {
  return { ticked: CHECKLIST_ITEMS.filter((i) => c[i.key]).length, total: CHECKLIST_ITEMS.length };
}

export interface RentalFormFacts {
  vehicleNumber: string;
  mileage: string;
  fuelLevel: string;
  checklist: ChecklistState;
  photos: number;
  customerName: string;
  customerConfirmed: boolean;
}

export interface RentalSectionState {
  id: string;
  title: string;
  status: SectionStatus;
  statusText?: string;
}

/** Status of each guided step — only the plate is required (as before); the rest is shown honestly. */
export function rentalSections(f: RentalFormFacts): RentalSectionState[] {
  const { ticked, total } = checklistCount(f.checklist);
  return [
    { id: 'rental-vehicle', title: 'Vehicle', status: f.vehicleNumber.trim() ? 'complete' : 'needs-input' },
    { id: 'rental-readings', title: 'Readings', status: f.mileage && f.fuelLevel ? 'complete' : 'optional' },
    {
      id: 'rental-condition',
      title: 'Condition',
      status: ticked === total ? 'complete' : 'optional',
      statusText: `${ticked} of ${total} ticked`,
    },
    { id: 'rental-photos', title: 'Photos', status: f.photos > 0 ? 'complete' : 'optional', statusText: `${f.photos} photo${f.photos === 1 ? '' : 's'}` },
    {
      id: 'rental-customer',
      title: 'Customer confirms',
      status: f.customerConfirmed ? 'complete' : 'optional',
      statusText: f.customerConfirmed ? 'Confirmed' : 'Not confirmed',
    },
  ];
}
