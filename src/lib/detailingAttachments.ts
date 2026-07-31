/**
 * Shared contract for detailing-job attachments uploaded from the web
 * (Command Center → expanded job → ATTACHMENT). Pure constants + guards only,
 * so both the route handler and the client tile import the same limits.
 */

/** Files accepted in one POST — keeps a single multipart body bounded. */
export const MAX_ATTACHMENTS_PER_REQUEST = 10;

/** Per-file ceiling, matching /api/uploads. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/**
 * Allowed upload types → stored extension. The extension is derived from the
 * validated MIME, never from the client filename — `name.split('.').pop()`
 * lets a crafted name traverse out of the upload dir (see /api/uploads).
 */
export const ATTACHMENT_EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'application/pdf': 'pdf',
};

/** `accept` attribute for the file picker — mirrors ATTACHMENT_EXT_BY_MIME. */
export const ATTACHMENT_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';

/**
 * Only app-relative upload paths may be persisted into
 * fc_detailing_jobs.photo_urls: the column is rendered as `src`/`href`, so any
 * other shape (javascript:, data:, an external host) is a stored-XSS vector.
 * AttachmentGrid re-applies the same test at render time.
 */
const UPLOAD_PATH = /^\/(api\/)?uploads\//;

export function isStorableAttachmentUrl(url: string): boolean {
  return UPLOAD_PATH.test(url);
}

/** `/api/uploads/<photoId>` → `<photoId>`; anything else (mobile's static
 *  `/uploads/...` paths included) → null, since only Photo-row URLs carry
 *  uploader metadata. */
export function photoIdFromUploadUrl(url: string): string | null {
  const match = /^\/api\/uploads\/([A-Za-z0-9_-]{1,100})$/.exec(url);
  return match ? match[1] : null;
}
