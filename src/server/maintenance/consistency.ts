import type { MileageReading } from '@/lib/maintenance/types';
import { MaintenanceError } from './errors';
/** Compare both sides of a backdated reading; max-ever alone loses chronology. */
export function assertMileageChronology(readings: MileageReading[], date: string, km: number) {
  if (readings.some((r) => r.date <= date && r.km > km)) {
    throw new MaintenanceError(
      'Mileage cannot be below an existing reading on or before this date.'
    );
  }
  if (readings.some((r) => r.date > date && r.km < km)) {
    throw new MaintenanceError('Mileage cannot exceed an existing reading after this date.');
  }
}
export function assertRetry(
  existing: { actorId: number; vehicleId: string; hash: string },
  actorId: number,
  vehicleId: string,
  hash: string
) {
  if (existing.actorId !== actorId || existing.vehicleId !== vehicleId || existing.hash !== hash)
    throw new MaintenanceError('This request ID was already used for a different operation.');
}
