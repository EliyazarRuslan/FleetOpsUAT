/**
 * Vehicle Voucher Forms — the three forms the phone offers (2026-11-17, A).
 *
 * The registry keeps six templates (each form in a Passenger and a Commercial
 * variant, so stored `voucher_type`, PDF titles and API validation are
 * unchanged). The CCR picks one of three forms; the variant comes from the
 * vehicle, by the rule the condition engine already uses to choose its
 * diagram (`diagramTypeFor` over the fleet `vehicle_type`). When that rule
 * cannot tell, the phone asks — never a silent guess.
 *
 * Client-safe module: pure data, no DB/server imports.
 */

import { PREOPEN_VOUCHER_TYPE } from '@/lib/preopen/types';
import { diagramTypeFor } from '@/lib/vehicleCondition/diagrams';
import type { DiagramType } from '@/lib/vehicleCondition/types';
import { rentalLegTypeId, type RentalLeg } from './rentalLegs';
import type { VehicleClass, VoucherTypeId } from './types';

/** The three forms every CCR is offered. */
export type RentalFamilyId = 'rental-st' | 'rental-lt' | 'exchange';
/** …plus the pre-open readiness check (Phase 2E), offered only while pre-open QC is on. */
export type VoucherFamilyId = RentalFamilyId | 'pre-open';

export interface VoucherFamily {
  id: VoucherFamilyId;
  /** Name on the picker. */
  label: string;
  /** One line under the name. */
  summary: string;
}

/** Picker order. */
export const VOUCHER_FAMILIES: readonly VoucherFamily[] = [
  { id: 'rental-st', label: 'Short-Term Rental', summary: 'Open and close · 12 checks' },
  { id: 'rental-lt', label: 'Long-Term Rental', summary: 'Open and close · full checklist' },
  { id: 'exchange', label: 'Vehicle Exchange', summary: 'Customer car and replacement · 4 stages' },
];

/**
 * The pre-open readiness check: one template for every vehicle. Deliberately
 * NOT in VOUCHER_FAMILIES — the picker adds it when the pre-open and
 * vehicle-condition flags are on and the server reports the schema ready.
 */
export const PREOPEN_FAMILY: VoucherFamily = {
  id: 'pre-open',
  label: 'Pre-Open Check',
  summary: 'Readiness check before a rental opens',
};

const TYPE_IDS: Record<RentalFamilyId, Record<VehicleClass, VoucherTypeId>> = {
  'rental-st': { PASSENGER: 'rental-st-passenger', COMMERCIAL: 'rental-st-commercial' },
  'rental-lt': { PASSENGER: 'rental-lt-passenger', COMMERCIAL: 'rental-lt-commercial' },
  exchange: { PASSENGER: 'exchange-passenger', COMMERCIAL: 'exchange-commercial' },
};

const NEEDS_LEG = 'A rental form needs its leg (open or close)';

/** The template id a new voucher of `family` gets for a vehicle of `vehicleClass`. A rental needs its leg. */
export function voucherTypeFor(
  family: VoucherFamilyId,
  vehicleClass: VehicleClass,
  leg?: RentalLeg,
): VoucherTypeId {
  if (family === 'pre-open') return PREOPEN_VOUCHER_TYPE;
  if (family === 'exchange') return TYPE_IDS[family][vehicleClass];
  if (!leg) throw new Error(NEEDS_LEG);
  return rentalLegTypeId(family === 'rental-st' ? 'st' : 'lt', leg, vehicleClass);
}

/**
 * The template id when the vehicle class is known or the form has a single
 * template (pre-open); null means the phone must ask Passenger or Commercial.
 */
export function templateIdFor(
  family: VoucherFamilyId,
  vehicleClass: VehicleClass | null,
  leg?: RentalLeg,
): VoucherTypeId | null {
  if (family === 'pre-open') return PREOPEN_VOUCHER_TYPE;
  if ((family === 'rental-st' || family === 'rental-lt') && !leg) throw new Error(NEEDS_LEG);
  return vehicleClass ? voucherTypeFor(family, vehicleClass, leg) : null;
}

/** Body outline → vehicle class. The generic outline (bus, motorcycle, unknown) has none. */
const CLASS_OF_DIAGRAM: Record<DiagramType, VehicleClass | null> = {
  CAR: 'PASSENGER',
  SUV_MPV: 'PASSENGER',
  VAN: 'COMMERCIAL',
  TRUCK_PICKUP: 'COMMERCIAL',
  GENERIC: null,
};

/**
 * The vehicle class for a raw fleet `vehicle_type` (the job card's
 * `vehicleType`), or null when it cannot be told — no vehicle, an unknown or
 * garbage type, a body the voucher forms do not cover. Null means: ask.
 */
export function vehicleClassOf(rawVehicleType: string | null | undefined): VehicleClass | null {
  return CLASS_OF_DIAGRAM[diagramTypeFor(rawVehicleType)];
}
