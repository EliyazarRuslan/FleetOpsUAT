import { createHash } from 'node:crypto';
import { db } from '@/server/db';
import { isSafeUploadUrl, photoIdFromUploadUrl } from '@/lib/detailingAttachments';
import { CHECKLIST_LABELS, CONDITION_SLOTS, flattenChecklistPhotoUrls } from '@/lib/detailingChecklist';
import type { DetailingJobPhotoSources } from '@/server/detailingPhotos';
import type { LabelledPdfPhoto } from './pdf';

/** Voucher PDFs are merged into the job's attachment list too — never a photo. */
const NON_IMAGE = /\.pdf(?:$|\?)/i;

const CUSTOMER_CAPTION = 'CUSTOMER VEHICLE';

/** Web uploads have no extension. Only confirmed images should affect captions or the draft key. */
async function imageUploadUrls(urls: readonly string[]): Promise<ReadonlySet<string>> {
  const ids = [...new Set(urls.map(photoIdFromUploadUrl).filter((id) => id !== null))];
  if (!ids.length) return new Set();
  try {
    const photos = await db.photo.findMany({
      where: { id: { in: ids } },
      select: { id: true, mimeType: true },
    });
    return new Set(photos.filter((p) => /^image\//i.test(p.mimeType)).map((p) => `/api/uploads/${p.id}`));
  } catch (error) {
    // The voucher can still print static mobile photos when metadata is unavailable.
    console.error('[agreement-signing] Could not load voucher upload types', error);
    return new Set();
  }
}

function printable(url: string, images: ReadonlySet<string>): boolean {
  if (url.startsWith('/api/uploads/')) return images.has(url);
  return isSafeUploadUrl(url) && !NON_IMAGE.test(url);
}

/**
 * The job's photos for the voucher contact sheet, grouped and captioned by
 * where they were taken: Customer's Vehicle, then Replacement Vehicle, then
 * any retired Front / Back / Dashboard slot.
 *
 * Customer's Vehicle = every visit's photos plus whatever on the job-level
 * list is in no tagged slot — the phone shows those untagged photos under
 * "Customer's Vehicle" too. A recovery job from the shared pool has no SRT
 * on its visits, so its customer photos only ever reach the job-level list.
 *
 * Reads all three columns rather than photo_urls alone, so a group that only
 * reached one of them still prints; a photo appears once, in its first group.
 */
export async function labelVoucherJobPhotos(sources: DetailingJobPhotoSources): Promise<LabelledPdfPhoto[]> {
  const tagged = new Set(flattenChecklistPhotoUrls(sources.checklist));
  const images = await imageUploadUrls([...sources.photoUrls, ...sources.visitPhotos, ...tagged]);
  const untagged = sources.photoUrls.filter((url) => !tagged.has(url));
  const seen = new Set<string>();
  const out: LabelledPdfPhoto[] = [];
  const addGroup = (urls: readonly string[], caption: string) => {
    let n = 0;
    for (const url of urls) {
      if (seen.has(url) || !printable(url, images)) continue;
      seen.add(url);
      n += 1;
      out.push({ url, caption: `${caption} ${n}` });
    }
  };
  addGroup([...sources.visitPhotos, ...untagged], CUSTOMER_CAPTION);
  addGroup(sources.checklist.replacement, CHECKLIST_LABELS.replacement.toUpperCase());
  for (const slot of CONDITION_SLOTS) addGroup(sources.checklist[slot], CHECKLIST_LABELS[slot].toUpperCase());
  return out;
}

/** Labelled photos first (e.g. the replacement dashboard), then the job's own, each url once. */
export function mergeVoucherPhotos(
  labelled: readonly LabelledPdfPhoto[],
  job: readonly LabelledPdfPhoto[],
): LabelledPdfPhoto[] {
  const first = new Set(labelled.map((photo) => photo.url));
  return [...labelled, ...job.filter((photo) => !first.has(photo.url))];
}

/**
 * Short fingerprint of the photos a voucher PDF prints (url + caption, in
 * order) — part of an interim PDF's file name, so a photo added after a stage
 * was signed gives the draft a fresh PDF instead of the stale one.
 */
export function voucherPhotoKey(photos: readonly LabelledPdfPhoto[]): string {
  return createHash('sha256')
    .update(JSON.stringify(photos.map((photo) => [photo.url, photo.caption])))
    .digest('hex');
}
