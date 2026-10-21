/**
 * Where a voucher signature PNG lives (Task 2.3, offline signing).
 *
 * The pad uploads through /api/mobile/photos with a device-minted
 * `clientPhotoId`, so its key is deterministic and owner-scoped
 * (`breakdown-photos/unlinked/{owner}/{clientPhotoId}.png` — see
 * photos/storageKey.ts). A sign queued offline therefore names the photo, not
 * a URL: the server derives the URL itself and answers SIGNATURE_PENDING
 * until the queued photo has landed. A live sign may still send the URL, but
 * only one under the caller's own key prefix is accepted.
 */
import { ownerSegment, storageKeyFor } from '@/app/api/mobile/photos/storageKey';
import { loadUploadBytes } from './uploadBytes';

/** Bucket the bare mobile photo upload uses (photos/route.ts). */
const SIGNATURE_BUCKET = 'breakdown-photos/unlinked';

export function signatureUrlFor(mobileUserId: string, clientPhotoId: string): string {
  return `/uploads/${storageKeyFor(SIGNATURE_BUCKET, mobileUserId, clientPhotoId, 'png').relativeKey}`;
}

/** URL prefix of every signature the caller can have uploaded. */
export function ownSignaturePrefix(mobileUserId: string): string {
  return `/uploads/${SIGNATURE_BUCKET}/${ownerSegment(mobileUserId)}/`;
}

export function isOwnSignatureUrl(mobileUserId: string, url: string): boolean {
  return url.startsWith(ownSignaturePrefix(mobileUserId)) && !url.includes('..');
}

/** True once the PNG's bytes are readable (disk or SharePoint mapping). */
export async function signatureStored(url: string): Promise<boolean> {
  return (await loadUploadBytes(url)) !== null;
}
