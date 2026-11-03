import { parsePhotoUrls } from '@/server/detailingPhotos';
import { parseChecklistPhotos } from '@/lib/detailingChecklist';
import { unionDetailingAttachmentUrls } from '@/lib/detailingAttachments';
import {
  normalizeWorkshopScopes,
  photoCaptionMap,
  withChecklistCaptions,
  type PhotoCaption,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';

/**
 * Every attachment a completed detailing job carries, for the read-only Job
 * Completed modal. Mobile saves write each photo to BOTH the job-level
 * photo_urls list and the visit pair (workshop_scopes[].photos); checklist
 * shots also land in checklist_photos. Older / partial rows may only have one
 * of those, so the three are unioned (order-preserving, deduped) rather than
 * trusting photo_urls alone.
 */

export interface CompletedJobAttachments {
  urls: string[];
  /** url → visit scope + capture time, or "Checklist · Front" style tag. */
  captions: Record<string, PhotoCaption>;
}

interface AttachmentColumns {
  photo_urls: string | null;
  checklist_photos: string | null;
  workshop_scopes: string | null;
}

export function buildCompletedJobAttachments(row: AttachmentColumns): CompletedJobAttachments {
  const pairs = normalizeWorkshopScopes(row.workshop_scopes);
  const checklist = parseChecklistPhotos(row.checklist_photos);

  const urls = unionDetailingAttachmentUrls({
    photoUrls: parsePhotoUrls(row.photo_urls),
    checklistPhotos: checklist,
    visitPhotoLists: pairs.map((p) => p.photos),
  });

  const captions = withChecklistCaptions(photoCaptionMap(pairs), checklist);
  return { urls, captions };
}
