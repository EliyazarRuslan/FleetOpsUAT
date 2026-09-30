import {
  uploadOrQueuePhotos,
  uploadOrQueuePhotosDetailed,
  type PhotoUploadResult,
  type PickedPhoto,
} from '@/lib/mobile/photoUpload';

/**
 * Upload detailing/recovery photos. Sends the job plate so SharePoint stores
 * them under FleetOps/{plate}/mobile-photos/ (not _unlinked).
 */
export async function uploadDetailingPhotos(
  photos: PickedPhoto[],
  token: string,
  vehicleNumber: string,
  jobId: string,
): Promise<string[]> {
  const fields: Record<string, string> = {};
  const plate = vehicleNumber.trim().toUpperCase();
  if (plate) fields.vehicleNumber = plate;
  if (jobId.trim()) fields.jobId = jobId.trim();
  return uploadOrQueuePhotos(photos, token, fields);
}

/**
 * Detailed variant of {@link uploadDetailingPhotos} — reports queued and
 * rejected outcomes so the caller can keep refused photos in the form.
 */
export async function uploadDetailingPhotosDetailed(
  photos: PickedPhoto[],
  token: string,
  vehicleNumber: string,
  jobId: string,
): Promise<PhotoUploadResult> {
  const fields: Record<string, string> = {};
  const plate = vehicleNumber.trim().toUpperCase();
  if (plate) fields.vehicleNumber = plate;
  if (jobId.trim()) fields.jobId = jobId.trim();
  return uploadOrQueuePhotosDetailed(photos, token, fields);
}

/**
 * Upload a dashboard-check photo, tagged with its reading's device id
 * (`readingKey`) so the server links it to that reading whether it lands
 * live or replays later from the offline queue.
 */
export async function uploadReadingPhoto(
  photo: PickedPhoto,
  token: string,
  vehicleNumber: string,
  jobId: string,
  clientReadingId: string,
): Promise<PhotoUploadResult> {
  const fields: Record<string, string> = { readingKey: clientReadingId };
  const plate = vehicleNumber.trim().toUpperCase();
  if (plate) fields.vehicleNumber = plate;
  if (jobId.trim()) fields.jobId = jobId.trim();
  return uploadOrQueuePhotosDetailed([photo], token, fields);
}
