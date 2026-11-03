// Vendor photo proxy reader (plan Task 2.12). Resolves one of a job's stored
// CCR photo URLs (already filtered by `isSafePhotoUrl` in repository.detail.ts)
// to bytes through the same storage path `/api/uploads/[id]` serves: SharePoint
// mapping first, then the Photo row's storage file, then local disk. Images
// only — anything else (PDF, video, SVG, unknown) is answered as not found.
import path from 'node:path';
import { db } from '@/server/db';
import { readFile as readStorageFile } from '@/lib/file-storage';
import { resolveServedBytes } from '@/server/sharepoint/serve';

/** Raster image types a vendor may view inline. SVG is excluded (script-capable). */
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif']);
const TYPE_BY_EXT: Readonly<Record<string, string>> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.gif': 'image/gif', '.heic': 'image/heic', '.heif': 'image/heif',
};

/** The image Content-Type for a stored type (falls back to the URL's extension), or null. */
export function imageContentType(stored: string | null | undefined, url: string): string | null {
  const raw = (stored ?? '').split(';')[0].trim().toLowerCase();
  const essence = raw === 'image/jpg' ? 'image/jpeg' : raw;
  if (IMAGE_TYPES.has(essence)) return essence;
  if (essence !== '' && essence !== 'application/octet-stream') return null;
  return TYPE_BY_EXT[path.extname(url).toLowerCase()] ?? null;
}

export interface PhotoBytes { buffer: Buffer; contentType: string }

const PHOTO_ROW_URL = /^\/api\/uploads\/([\w-]+)$/;

async function readPhotoRow(id: string): Promise<{ buffer: Buffer; stored: string | null } | null> {
  const photo = await db.photo.findUnique({ where: { id } });
  if (!photo) return null;
  const byStorage = await resolveServedBytes({ storageSubPath: photo.filename });
  if (byStorage) return { buffer: byStorage.buffer, stored: photo.mimeType || byStorage.contentType };
  try {
    return { buffer: await readStorageFile(photo.filename), stored: photo.mimeType };
  } catch {
    return null;
  }
}

/** Bytes + image Content-Type for a stored photo URL, or null when missing / not an image. */
export async function readVendorPhoto(url: string): Promise<PhotoBytes | null> {
  const direct = await resolveServedBytes({ appUrl: url });
  let found: { buffer: Buffer; stored: string | null } | null = direct
    ? { buffer: direct.buffer, stored: direct.contentType }
    : null;
  if (!found) {
    const m = PHOTO_ROW_URL.exec(url);
    if (m) found = await readPhotoRow(m[1]);
  }
  if (!found) return null;
  const contentType = imageContentType(found.stored, url);
  return contentType ? { buffer: found.buffer, contentType } : null;
}
