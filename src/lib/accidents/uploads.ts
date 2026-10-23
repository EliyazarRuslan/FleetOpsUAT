/**
 * Accident statement files (sketch, damage photos, IC / DL copies, police
 * reports, the statement PDFs) live under one upload bucket whose bytes sit in
 * the PRIVATE uploads root (outside public/ — src/lib/privateUploads.ts), so
 * static serving cannot reach them at all. They are only served through
 * access-checked routes. Defence in depth: next.config.ts still rewrites the
 * bucket to /api/media before static serving, and the media route refuses it
 * after percent-decoding and lower-casing.
 */
import { isPrivateUploadKey } from '@/lib/privateUploads';

export const ACCIDENT_UPLOAD_BUCKET = 'accident-reports';

/** True for `/uploads/accident-reports/**` path segments (as the media route sees them), decoded and any case. */
export function isAccidentUploadPath(segments: readonly string[]): boolean {
  return segments.length > 0 && isPrivateUploadKey(segments.join('/'));
}

/** Server-issued accident upload url shape — anything else is never read back. */
export const ACCIDENT_UPLOAD_URL = /^\/uploads\/accident-reports\/[A-Za-z0-9_-]{1,120}(?:\/[A-Za-z0-9_-]{1,120}){0,2}\/[A-Za-z0-9_.-]{1,160}$/;

export function isAccidentUploadUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && ACCIDENT_UPLOAD_URL.test(url) && !url.includes('..');
}
