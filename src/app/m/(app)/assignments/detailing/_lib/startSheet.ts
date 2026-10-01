import { energyFor, type Energy, type ReadingRole } from '@/lib/vehicleReadings';
import type { ReplacementCardFields } from './useReplacementChecks';

interface ServiceRecord { last: number | null; lastDate: string | null; next: number | null }

interface StartSheetVehicles {
  customer: { vehicleNumber: string; fuelType: string; service: ServiceRecord; jobKm: number | null };
  replacement: { vehicleNumber: string; fuelType: string; card: ReplacementCardFields };
}

export interface StartSheetVehicleProps {
  eyebrow: string;
  vehicleNumber: string;
  energy: Energy;
  floorKm: number | null;
  lastServiceKm: number | null;
  lastServiceDate: string | null;
  nextServiceKm: number | null;
  previousKm: number | null;
  previousLabel: string;
}

/**
 * The vehicle-specific props of the Start dashboard check sheet for the vehicle
 * the CCR picked. Both are floored at their own fleet-master last servicing
 * mileage; only the customer vehicle has a "previous visit" job reading.
 */
export function startSheetVehicleProps(role: ReadingRole, v: StartSheetVehicles): StartSheetVehicleProps {
  if (role === 'REPLACEMENT') {
    const c = v.replacement.card;
    return {
      eyebrow: 'Start visit · Replacement vehicle',
      vehicleNumber: v.replacement.vehicleNumber,
      energy: energyFor(v.replacement.fuelType),
      floorKm: c.replacementLastServicingMileage ?? null,
      lastServiceKm: c.replacementLastServicingMileage ?? null,
      lastServiceDate: c.replacementLastServicingDate ?? null,
      nextServiceKm: c.replacementNextServicingMileage ?? null,
      previousKm: c.replacementHandoverKm ?? null,
      previousLabel: 'At handover',
    };
  }
  return {
    eyebrow: 'Start visit · Customer vehicle',
    vehicleNumber: v.customer.vehicleNumber,
    energy: energyFor(v.customer.fuelType),
    floorKm: v.customer.service.last,
    lastServiceKm: v.customer.service.last,
    lastServiceDate: v.customer.service.lastDate,
    nextServiceKm: v.customer.service.next,
    previousKm: v.customer.jobKm,
    previousLabel: 'Previous visit',
  };
}
