/**
 * Read the bytes behind an app-relative upload URL, covering both shapes the
 * `^/(api/)?uploads/` guard admits:
 *
 *   /uploads/…            statically served file under public/ (how
 *                         /api/mobile/photos persists uploads)
 *   /api/uploads/<id>     a Prisma Photo row whose `filename` is the subPath
 *                         under FILE_STORAGE_ROOT (see /api/uploads/[id])
 *
 * Returns null for anything unresolvable — a missing signature image degrades
 * to an unsigned slot on the PDF rather than failing the whole render.
 */
import { db } from '@/server/db';
import { readFile } from '@/lib/file-storage';
import { defaultVoucherImageLoader } from './pdf';

const API_UPLOAD = /^\/api\/uploads\/([A-Za-z0-9_-]{1,120})$/;

export async function loadUploadBytes(url: string): Promise<Buffer | null> {
  const apiMatch = API_UPLOAD.exec(url);
  if (apiMatch) {
    try {
      const photo = await db.photo.findUnique({
        where: { id: apiMatch[1] },
        select: { filename: true },
      });
      if (!photo) return null;
      return await readFile(photo.filename);
    } catch (error) {
      console.error('[voucher-upload-bytes] failed to read photo:', error);
      return null;
    }
  }

  return defaultVoucherImageLoader(url);
}
