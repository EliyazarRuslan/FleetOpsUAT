import type { ChainSummary, CoverLoad } from '@/lib/replacementChain';
import { POOL_STATUS_OPTIONS } from '@/components/replacements/poolStatus';

/** Shared tooltip for a field the current role cannot edit. */
export const NO_EDIT_TITLE = 'Your role has no edit permission for this field';
export const NO_ACTION_TITLE = 'Not permitted for your role';

/** Allocation-group label for vehicles without a category. */
export const UNALLOCATED = 'Unallocated';

export interface ReplacementVehicle {
  id: string;
  allocation: string | null;
  category: string | null;
  obuUnit: string | null;
  vehicle: string;
  makeModel: string | null;
  colour: string | null;
  ord: string | null;
  status: string;
  newRemarks: string | null;
  vepInstall: string | null;
  dateOut: string | null;
  daysOut: number | null;
  dateReadyToReturn: string | null;
  remarks: string | null;
  carParkLocation: string | null;
  carParkDriver: string | null;
  inCarCamera: string | null;
  ownership: string | null;
  mileage: number | null;
  location: string | null;
  replacementReason: string | null;
  le: string | null;
  customer: string | null;
  reservationDate: string | null;
  testDriveDate: string | null;
  rollOutDate: string | null;
  rentalPeriodSt: string | null;
  rentalPeriodLt: string | null;
  replacementFor: string | null;
}

export interface Stats {
  total: number;
  available: number;
  replacementOut: number;
  workshop: number;
  reserved: number;
  shortTerm: number;
}

// Status vocabulary + tone classes live in a shared module so the Table view
// and the Board view (PoolBoard) stay in sync. Pills and row washes are
// both derived from POOL_STATUS_TONE there — no second palette here.
export const STATUS_OPTIONS = POOL_STATUS_OPTIONS;

export function s(v: unknown): string { return v != null ? String(v) : ''; }

export type PoolGroup = [string, ReplacementVehicle[]];

/** Row-level callbacks + assign-mode context shared by the lg/md tables and mobile cards. */
export interface PoolRowContext {
  assignVehicle: string | null;
  /** Pool vehicle id whose assign PATCH is in flight, else null. */
  assigningId: string | null;
  onAssign: (poolVehicleId: string) => void;
  canEdit: (field: string) => boolean;
  canAssign: boolean;
  onSave: (id: string, key: string, val: string) => void;
  onSwap: (rootVehicle: string) => void;
  chainFor: (root: string | null) => ChainSummary | undefined;
  /** Open roots a cover vehicle holds right now (multi-root cover). */
  loadFor: (plate: string | null) => CoverLoad | undefined;
  /** Release one root from a cover; the last root frees the vehicle to `releasedStatus`. */
  onReleaseRoot: (vehicle: string, root: string, releasedStatus: string) => void;
  expandedId: string | null;
  onToggleExpanded: (id: string | null) => void;
}
