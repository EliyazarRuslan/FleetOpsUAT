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

import { diagramTypeFor } from '@/lib/vehicleCondition/diagrams';
import type { DiagramType } from '@/lib/vehicleCondition/types';
import type { VehicleClass, VoucherTypeId } from './types';

/** The three forms every CCR is offered. */
export type RentalFamilyId = 'rental-st' | 'rental-lt' | 'exchange';
export type VoucherFamilyId = RentalFamilyId;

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

const TYPE_IDS: Record<RentalFamilyId, Record<VehicleClass, VoucherTypeId>> = {
  'rental-st': { PASSENGER: 'rental-st-passenger', COMMERCIAL: 'rental-st-commercial' },
  'rental-lt': { PASSENGER: 'rental-lt-passenger', COMMERCIAL: 'rental-lt-commercial' },
  exchange: { PASSENGER: 'exchange-passenger', COMMERCIAL: 'exchange-commercial' },
};

/** The template id a new voucher of `family` gets for a vehicle of `vehicleClass`. */
export function voucherTypeFor(family: VoucherFamilyId, vehicleClass: VehicleClass): VoucherTypeId {
  return TYPE_IDS[family][vehicleClass];
}

/**
 * The template id when the vehicle class is known; null means the phone must
 * ask Passenger or Commercial.
 */
export function templateIdFor(family: VoucherFamilyId, vehicleClass: VehicleClass | null): VoucherTypeId | null {
  return vehicleClass ? TYPE_IDS[family][vehicleClass] : null;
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
