import { uploadOrQueuePhotos } from '@/lib/mobile/photoUpload';
import { getMobileToken } from '@/lib/mobile/client';

/**
 * Upload a captured signature PNG and return its public `/uploads/` URL.
 *
 * Goes through the same mobile photo endpoint as job photos. That path queues
 * when the device is offline and returns no URL — for a signature that would
 * mean the customer signs and nothing is recorded, so an empty result is
 * raised as an error instead of being treated as success.
 */
export async function uploadSignature(blob: Blob): Promise<string> {
  const token = getMobileToken();
  if (!token) throw new Error('Your session expired — sign in again.');

  const file = new File([blob], 'signature.png', { type: 'image/png' });
  const previewUrl = URL.createObjectURL(blob);
  try {
    const urls = await uploadOrQueuePhotos([{ file, previewUrl, kind: 'image' }], token);
    if (urls.length === 0) {
      throw new Error('Signature could not be uploaded — check your connection and sign again.');
    }
    return urls[0];
  } finally {
    URL.revokeObjectURL(previewUrl);
  }
}
