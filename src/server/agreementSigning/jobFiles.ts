/**
 * Store a PDF on a detailing job exactly the way job attachments are stored
 * (attachments/route.ts): plate folder via putStorageFile, a Photo row, the
 * `/api/uploads/<id>` mapping, then the URL merged into photo_urls.
 */
import { randomBytes } from 'node:crypto';
import { sql } from '@/lib/db';
import { isStorableAttachmentUrl } from '@/lib/detailingAttachments';
import { db } from '@/server/db';
import { mergeDetailingJobPhotoUrls } from '@/server/detailingPhotos';
import { mapExtraAppUrl, putStorageFile } from '@/server/sharepoint/store';

const CATEGORY = 'detailing';
const PDF = 'application/pdf';

export async function jobPlate(pool: sql.ConnectionPool, jobId: string): Promise<string | null> {
  const result = await pool.request().input('id', sql.NVarChar(100), jobId)
    .query<{ vehicle_number: string | null }>('SELECT TOP 1 vehicle_number FROM fc_detailing_jobs WHERE id = @id');
  return result.recordset[0]?.vehicle_number?.trim() || null;
}

/** Filename stem safe for SharePoint and disk; never empty. */
export function fileStem(name: string): string {
  const stem = name.replace(/\.pdf$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  return stem.slice(0, 80) || 'agreement';
}

type StoreArgs = {
  jobId: string; plate: string | null; bytes: Uint8Array; storedName: string;
  caption: string; uploadedByUserId: number | null;
};

/** Stores the bytes and creates the Photo row. Does not touch photo_urls. */
export async function storeJobPdf(args: StoreArgs): Promise<{ photoId: string; url: string }> {
  const buffer = Buffer.from(args.bytes);
  const subPath = `photos/${CATEGORY}/${Date.now()}-${randomBytes(4).toString('hex')}-${args.storedName}`;
  const stored = await putStorageFile({
    buffer, mimeType: PDF, category: CATEGORY, vehicleNumber: args.plate, subPath,
  });
  const photo = await db.photo.create({
    data: {
      category: CATEGORY, filename: stored.subPath, mimeType: PDF, sizeBytes: buffer.byteLength,
      caption: args.caption.slice(0, 500), uploadedByUserId: args.uploadedByUserId,
    },
  });
  const url = `/api/uploads/${photo.id}`;
  if (!isStorableAttachmentUrl(url)) throw new Error('Minted upload URL failed the attachment guard');
  if (stored.driveItemId) {
    await mapExtraAppUrl({
      driveItemId: stored.driveItemId, appUrl: url, vehicleNumber: args.plate, category: CATEGORY, contentType: PDF,
    });
  }
  return { photoId: photo.id, url };
}

export async function attachToJob(jobId: string, url: string): Promise<void> {
  if (!(await mergeDetailingJobPhotoUrls(jobId, [url]))) throw new Error(`Detailing job ${jobId} not found`);
}
