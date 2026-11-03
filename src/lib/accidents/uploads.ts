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

/**
 * A server-issued accident url inside one scope folder — `<reportId>/` for a
 * statement's files, `<caseId>/` for case files, `<caseId>/<reportId>/` for
 * its PDFs. Every read checks this first, so a url that names another
 * report's file (a forged or stale reference) is never opened.
 */
export function isAccidentFileIn(url: string | null | undefined, ...scope: string[]): url is string {
  if (!isAccidentUploadUrl(url) || scope.length === 0 || scope.some((s) => !/^[A-Za-z0-9_-]{1,120}$/.test(s))) return false;
  return url.startsWith(`/uploads/${ACCIDENT_UPLOAD_BUCKET}/${scope.join('/')}/`);
}
