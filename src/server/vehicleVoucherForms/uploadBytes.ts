/**
 * Read the bytes behind an app-relative upload URL for the voucher PDF —
 * signatures and the linked job's photos.
 *
 * Goes through the SAME resolver the phone uses for `/uploads/*` (rewritten to
 * /api/media → {@link resolveServedBytes}): SharePoint mapping first, then the
 * configured uploads root on disk. Before this, the PDF read local disk only,
 * so on an environment with SHAREPOINT_ENABLED (or a custom UPLOADS_ROOT) the
 * signature showed on the phone but printed as "unsigned" on the PDF.
 *
 * Fallbacks keep the older shapes working:
 *   /api/uploads/<id>     a Prisma Photo row whose `filename` is the subPath
 *                         under FILE_STORAGE_ROOT (see /api/uploads/[id])
 *   /uploads/…            public/uploads or FILE_STORAGE_ROOT on this disk
 *
 * Returns null for anything unresolvable — a missing image degrades to an
 * unsigned slot / absent photo on the PDF rather than failing the render.
 */
import { db } from '@/server/db';
import { readFile } from '@/lib/file-storage';
import { resolveServedBytes } from '@/server/sharepoint/serve';
import { defaultVoucherImageLoader } from './pdf';

const API_UPLOAD = /^\/api\/uploads\/([A-Za-z0-9_-]{1,120})$/;

async function fromPhotoRow(id: string): Promise<Buffer | null> {
  try {
    const photo = await db.photo.findUnique({ where: { id }, select: { filename: true } });
    if (!photo) return null;
    return await readFile(photo.filename);
  } catch (error) {
    console.error('[voucher-upload-bytes] failed to read photo:', error);
    return null;
  }
}

export async function loadUploadBytes(url: string): Promise<Buffer | null> {
  try {
    const served = await resolveServedBytes({ appUrl: url });
    if (served) return served.buffer;
  } catch (error) {
    console.error(`[voucher-upload-bytes] resolver failed for ${url}:`, error);
  }

  const apiMatch = API_UPLOAD.exec(url);
  if (apiMatch) return fromPhotoRow(apiMatch[1]);

  return defaultVoucherImageLoader(url);
}
