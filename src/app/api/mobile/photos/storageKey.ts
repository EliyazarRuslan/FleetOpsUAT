// Owner-scoped deterministic storage keys for mobile uploads (moved out of
// route.ts so the vehicle-condition upload shares them).
import { createHash, randomUUID } from 'node:crypto';

export const SAFE_ID = /^[A-Za-z0-9_-]{1,120}$/;

export function isSafeId(value: string): boolean {
  return SAFE_ID.test(value);
}

/**
 * Path-safe segment identifying the authenticated uploader.
 *
 * TRUST BOUNDARY. `clientPhotoId` is chosen by the client, and the
 * `unlinked/` buckets are shared by every mobile user, so a client-supplied
 * deterministic key must never be the WHOLE key: a guessed id would otherwise
 * let one runner's upload overwrite another's bytes, while the DB guards —
 * keyed on a different claim/report — still inserted a row pointing at the
 * swapped file. This segment is the server-controlled half that makes that
 * impossible, and it is applied as its own PATH SEGMENT rather than a
 * hyphen-joined prefix so the split stays unambiguous no matter what
 * characters a future id strategy (uuid, an SSO subject) puts in either half.
 *
 * `MobileUser.id` is a `cuid()` and so already safe-id shaped, but it is DB
 * data — anything unexpected is hashed rather than trusted into a filesystem
 * path. Deterministic either way, so a replay from the same user still
 * resolves to the same key, which is what keeps the upload idempotent.
 */
export function ownerSegment(userId: string): string {
  return isSafeId(userId)
    ? userId
    : createHash('sha256').update(userId).digest('hex').slice(0, 32);
}

export interface StorageKey {
  /** App-relative path under `/uploads/` — owner-scoped by a subfolder. */
  relativeKey: string;
  /**
   * SharePoint filename, set only for an owner-scoped key. SharePoint's
   * layout is flat per category, so the subfolder cannot carry the owner
   * there; it is hyphen-joined into the name instead. The ambiguity that
   * costs is confined to SharePoint's own namespace — the app URL, the DB
   * rows and the disk layout all keep the structural split.
   */
  sharePointFileName?: string;
}

/**
 * Where this upload's bytes go. With a `clientPhotoId` the key is
 * deterministic (so a replay overwrites rather than duplicates) and scoped by
 * {@link ownerSegment}; without one it stays a server-minted random name.
 */
export function storageKeyFor(
  bucket: string,
  ownerId: string,
  clientPhotoId: string | null,
  ext: string,
): StorageKey {
  if (!clientPhotoId) return { relativeKey: `${bucket}/${randomUUID()}.${ext}` };
  const owner = ownerSegment(ownerId);
  return {
    relativeKey: `${bucket}/${owner}/${clientPhotoId}.${ext}`,
    sharePointFileName: `${owner}-${clientPhotoId}.${ext}`,
  };
}
