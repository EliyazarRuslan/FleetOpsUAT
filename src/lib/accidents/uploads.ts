/**
 * Accident statement files (sketch, damage photos, IC / DL copies, police
 * reports, the signed PDF with full NRIC) live under one upload bucket that
 * the public media route refuses: they are only served through
 * access-checked routes (mobile: the statement's creator / job teammate).
 * next.config.ts rewrites the bucket to /api/media BEFORE static serving so a
 * file on this host's disk cannot bypass the refusal.
 */
export const ACCIDENT_UPLOAD_BUCKET = 'accident-reports';

/** True for `/uploads/accident-reports/**` path segments (as the media route sees them). */
export function isAccidentUploadPath(segments: readonly string[]): boolean {
  return segments[0]?.toLowerCase() === ACCIDENT_UPLOAD_BUCKET;
}

/** Server-issued accident upload url shape — anything else is never read back. */
export const ACCIDENT_UPLOAD_URL = /^\/uploads\/accident-reports\/[A-Za-z0-9_-]{1,120}(?:\/[A-Za-z0-9_-]{1,120}){0,2}\/[A-Za-z0-9_.-]{1,160}$/;

export function isAccidentUploadUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && ACCIDENT_UPLOAD_URL.test(url) && !url.includes('..');
}
