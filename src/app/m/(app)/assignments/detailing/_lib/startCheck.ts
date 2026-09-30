import { getMobileToken } from '@/lib/mobile/client';
import type { DashboardCheck } from '../_components/mileage/DashboardCheckSheet';
import { uploadReadingPhoto } from './uploadDetailingPhotos';

/** Start body additions for a visit Start: the mileage and the full dashboard check. */
export function startPayload(check?: DashboardCheck): { currentMileage?: number; reading?: DashboardCheck['reading'] } {
  return check ? { currentMileage: check.reading.odometer, reading: check.reading } : {};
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
