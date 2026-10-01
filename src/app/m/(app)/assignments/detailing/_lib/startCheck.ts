import { getMobileToken } from '@/lib/mobile/client';
import type { ReadingInput, ReadingRole } from '@/lib/vehicleReadings';
import type { DashboardCheck } from '../_components/mileage/DashboardCheckSheet';
import { uploadReadingPhoto } from './uploadDetailingPhotos';

/** Start body additions for a visit Start: the dashboard check and which vehicle it reads. */
export interface StartBody {
  currentMileage?: number;
  reading?: ReadingInput;
  readingRole?: ReadingRole;
}

/**
 * The Start body for a check. `currentMileage` is only the customer vehicle's
 * — a REPLACEMENT reading must not update the job's current mileage, so it
 * rides as the reading alone with its role.
 */
export function startPayload(check?: DashboardCheck, role: ReadingRole = 'USER'): StartBody {
  if (!check) return {};
  return role === 'USER'
    ? { currentMileage: check.reading.odometer, reading: check.reading, readingRole: 'USER' }
    : { reading: check.reading, readingRole: 'REPLACEMENT' };
}

/**
 * Upload the Start check's dashboard photo, tagged with its reading id —
 * called after the start is sent or queued, so offline it replays behind the
 * start. Best-effort: a failure is logged; the photo is retried from Sync.
 */
export function uploadStartCheckPhoto(check: DashboardCheck | undefined, vehicleNumber: string, jobId: string): void {
  const token = getMobileToken();
  if (!check || !token) return;
  void uploadReadingPhoto(check.photo, token, vehicleNumber, jobId, check.reading.clientReadingId).catch((err) =>
    console.error('[detailing] dashboard photo upload failed:', err),
  );
}
