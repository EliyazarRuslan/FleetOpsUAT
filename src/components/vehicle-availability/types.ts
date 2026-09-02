/** Shared types for the Vehicle Availability module. */

/** Fields editable via PATCH /api/vehicle-availability (server whitelist mirrors this). */
export type AvailabilityEditableField =
  | 'status'
  | 'category'
  | 'remarks'
  | 'mileage'
  | 'customer'
  | 'dateOut'
  | 'daysOut'
  | 'dateReadyToReturn'
  | 'location'
  | 'ordDate'
  | 'vepInstall'
  | 'contractEndDate'
  | 'company'
  | 'sales';

/** Stage an inline edit; persisted when the page-level SaveBar flushes. */
export type AvailabilitySave = (id: number, field: AvailabilityEditableField, value: string) => void;

export interface AvailabilityRow {
  id: number;
  sourceTab: string;
  category: string | null;
  /** Car-park level from the ops workbook ("TPY Lv3", "R", "S"…). null until the column migration runs. */
  parking: string | null;
  obuUnit: string | null;
  vehicleNo: string;
  makeModel: string | null;
  colour: string | null;
  ordDate: string | null;
  status: string | null;
  ageYears: string | null;
  mileage: string | null;
  contractEndDate: string | null;
  vepInstall: string | null;
  dateOut: string | null;
  daysOut: string | null;
  dateReadyToReturn: string | null;
  remarks: string | null;
  cartrack: string | null;
  carParkLocation: string | null;
  inCarCamera: string | null;
  ownership: string | null;
  location: string | null;
  replacementInfo: string | null;
  le: string | null;
  customer: string | null;
  reservationDate: string | null;
  testDriveDatetime: string | null;
  rollOutDate: string | null;
  rentalPeriodSt: string | null;
  rentalPeriodLt: string | null;
  company: string | null;
  sales: string | null;
}

export interface AvailabilityStats {
  total: number;
  byStatus: Record<string, number>;
  byCategory: Record<string, number>;
}

export const TAB_KEYS = ['close-rental', 'available', 'loust', 'long-term'] as const;

export type TabKey = (typeof TAB_KEYS)[number];

export function isTabKey(value: string): value is TabKey {
  return (TAB_KEYS as readonly string[]).includes(value);
}
