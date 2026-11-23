import {
  uploadOrQueuePhotos,
  uploadOrQueuePhotosDetailed,
  type PhotoUploadResult,
  type PickedPhoto,
} from '@/lib/mobile/photoUpload';
import type { JobPhotoGroup } from '@/lib/detailingChecklist';

/**
 * The fields sent with a job photo: the plate (SharePoint folder), the job,
 * and — for a photo of the job form itself — its group, which lets the server
 * attach it to the job whenever it arrives, also late from the phone's queue.
 * A receipt or a signature passes no group and is attached by its own form.
 */
function jobPhotoFields(vehicleNumber: string, jobId: string, group?: JobPhotoGroup): Record<string, string> {
  const fields: Record<string, string> = {};
  const plate = vehicleNumber.trim().toUpperCase();
  if (plate) fields.vehicleNumber = plate;
  if (jobId.trim()) fields.jobId = jobId.trim();
  if (group && fields.jobId) fields.photoGroup = group;
  return fields;
}

/**
 * Upload detailing/recovery photos. Sends the job plate so SharePoint stores
 * them under FleetOps/{plate}/mobile-photos/ (not _unlinked).
 */
export async function uploadDetailingPhotos(
  photos: PickedPhoto[],
  token: string,
  vehicleNumber: string,
  jobId: string,
  group?: JobPhotoGroup,
): Promise<string[]> {
  return uploadOrQueuePhotos(photos, token, jobPhotoFields(vehicleNumber, jobId, group));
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
  group?: JobPhotoGroup,
): Promise<PhotoUploadResult> {
  return uploadOrQueuePhotosDetailed(photos, token, jobPhotoFields(vehicleNumber, jobId, group));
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
