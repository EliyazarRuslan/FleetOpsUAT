import { createHash } from 'node:crypto';
import { isSafeUploadUrl } from '@/lib/detailingAttachments';
import { CHECKLIST_LABELS, CONDITION_SLOTS } from '@/lib/detailingChecklist';
import type { DetailingJobPhotoSources } from '@/server/detailingPhotos';
import type { LabelledPdfPhoto } from './pdf';

/** Voucher PDFs are merged into the job's attachment list too — never a photo. */
const NON_IMAGE = /\.pdf(?:$|\?)/i;

const CUSTOMER_CAPTION = 'CUSTOMER VEHICLE';
const OTHER_CAPTION = 'PHOTO';

function printable(url: string): boolean {
  return isSafeUploadUrl(url) && !NON_IMAGE.test(url);
}

/**
 * The job's photos for the voucher contact sheet, grouped and captioned by
 * where they were taken: Customer's Vehicle (every visit's photos), then
 * Replacement Vehicle, then any retired Front / Back / Dashboard slot, then
 * whatever else is only on the job-level list ("PHOTO n" — e.g. web uploads).
 *
 * Reads all three columns rather than photo_urls alone, so a group that only
 * reached one of them still prints; a photo appears once, in its first group.
 */
export function labelVoucherJobPhotos(sources: DetailingJobPhotoSources): LabelledPdfPhoto[] {
  const seen = new Set<string>();
  const out: LabelledPdfPhoto[] = [];
  const addGroup = (urls: readonly string[], caption: string) => {
    let n = 0;
    for (const url of urls) {
      if (seen.has(url) || !printable(url)) continue;
      seen.add(url);
      n += 1;
      out.push({ url, caption: `${caption} ${n}` });
    }
  };
  addGroup(sources.visitPhotos, CUSTOMER_CAPTION);
  addGroup(sources.checklist.replacement, CHECKLIST_LABELS.replacement.toUpperCase());
  for (const slot of CONDITION_SLOTS) addGroup(sources.checklist[slot], CHECKLIST_LABELS[slot].toUpperCase());
  addGroup(sources.photoUrls, OTHER_CAPTION);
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
