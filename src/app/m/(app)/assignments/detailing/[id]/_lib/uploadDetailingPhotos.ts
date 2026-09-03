import { uploadOrQueuePhotos, type PickedPhoto } from '@/lib/mobile/photoUpload';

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
