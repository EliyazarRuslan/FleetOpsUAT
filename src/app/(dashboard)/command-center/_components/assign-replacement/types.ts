import type { CoverLoad } from '@/lib/replacementChain';

/** Shared shapes for the Assign Replacement modal and its candidate sources. */

export interface PoolVehicle {
  id: string;
  vehicle: string | null;
  makeModel: string | null;
  colour: string | null;
  status: string | null;
  allocation: string | null;
  location: string | null;
  ord: string | null;
  carParkLocation: string | null;
}

export interface PoolResponse {
  success: boolean;
  data: PoolVehicle[];
}

export interface AvailabilityVehicle {
  id: number;
  vehicleNo: string | null;
  makeModel: string | null;
  colour: string | null;
  status: string | null;
  category: string | null;
  location: string | null;
  carParkLocation: string | null;
  ordDate: string | null;
  company: string | null;
  contractEndDate: string | null;
}

export interface AvailabilityResponse {
  success: boolean;
  data: AvailabilityVehicle[];
}

/** One candidate row — from the Replacement Pool or the Vehicle Availability register
 *  (including its LOUST and Long Term tabs), or a vehicle already out on cover. */
export interface Candidate {
  key: string;
  source: 'pool' | 'availability';
  assignId: string | number;
  vehicle: string | null;
  makeModel: string | null;
  colour: string | null;
  tag: string | null;
  location: string | null;
  ord: string | null;
  /** Badge text; anything other than 'Available' renders in the neutral tone. */
  badge: string;
  /** Long Term only — which customer currently holds the vehicle. */
  company?: string | null;
  /** Long Term only — when the current contract ends. */
  contractEnd?: string | null;
  /** On cover only — the contract vehicles this candidate is already out for. */
  coverLoad?: CoverLoad;
}

export type SourceTab = 'pool' | 'availability' | 'loust' | 'long-term' | 'on-cover';

/** How a vehicle that already covers other contract vehicles takes on one more. */
export type CoverMode = 'extend' | 'swap';

export const SOURCE_TABS: { key: SourceTab; label: string }[] = [
  { key: 'pool', label: 'Replacement Pool' },
  { key: 'availability', label: 'Vehicle Availability' },
  { key: 'loust', label: 'LOUST' },
  { key: 'long-term', label: 'Long Term' },
  { key: 'on-cover', label: 'On cover' },
];

export const TAB_HINTS: Record<SourceTab, string> = {
  pool: 'available · pool status = Available or Interim',
  availability: 'available · availability status = Available or Interim',
  loust: 'available · LOUST status = Available or Interim',
  'long-term': 'long term vehicles · whole register',
  'on-cover': 'already out on cover · pick one to also cover this vehicle, or move it',
};

/** Pool / availability statuses that mean "already out covering someone". */
export const ON_COVER_STATUSES = ['Replacement', 'Reserved For Replacement'] as const;

/** Where a released cover vehicle goes when a new vehicle takes over. */
export const RELEASED_STATUS_OPTIONS = [
  { value: 'Workshop', label: 'Workshop' },
  { value: 'Available', label: 'Available' },
  { value: 'Pending QC', label: 'Pending QC' },
];

/** Chain context for the target vehicle (the API resolves the root). */
export interface ChainInfo {
  requested: string;
  root: string;
  activeCover: string | null;
}
