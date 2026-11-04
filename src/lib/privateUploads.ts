/**
 * Where an upload's bytes sit on local disk (the non-SharePoint fallback).
 * Private buckets go under privateUploadsRoot() — outside public/, so Next's
 * static serving can never reach them whatever the URL casing or encoding —
 * and everything else keeps public/uploads. The app URL stays `/uploads/<key>`
 * for both (the DB convention and XSS allowlists are unchanged).
 */
import path from 'node:path';
import { privateUploadsRoot, uploadsRoot } from './runtimeRoots';

/**
 * First-segment buckets kept out of public/ (and off SharePoint):
 * accident statements (NRIC, IC copies), damage settlement PDFs (customer
 * name, agreement, charges — spec 2026-10-26 §8) and pre-open QC Log PDFs
 * (staff names, signatures — spec 2026-11-02 §9).
 */
export const PRIVATE_UPLOAD_BUCKETS: readonly string[] = ['accident-reports', 'damage-settlements', 'preopen-qc'];

/** Percent-decode until stable (bounded), so `%2561…` cannot hide a bucket name. */
export function decodeUploadPath(raw: string): string {
  let out = raw;
  for (let i = 0; i < 3; i += 1) {
    let next: string;
    try {
      next = decodeURIComponent(out);
    } catch {
      return out;
    }
    if (next === out) return out;
    out = next;
  }
  return out;
}

/** `accident-reports/…`, `/uploads/Accident-Reports/…`, encoded forms included. */
export function isPrivateUploadKey(relativeKey: string): boolean {
  const parts = decodeUploadPath(relativeKey).replace(/\\/g, '/').split('/').filter(Boolean);
  const first = (parts[0] === 'uploads' ? parts[1] : parts[0])?.toLowerCase();
  return Boolean(first && PRIVATE_UPLOAD_BUCKETS.includes(first));
}

interface Roots {
  publicRoot: string;
  privateRoot: string;
}

/** Absolute disk path for an upload key, or null when it would escape its root. */
export function uploadDiskPath(
  relativeKey: string, roots: Roots = { publicRoot: uploadsRoot(), privateRoot: privateUploadsRoot() },
): string | null {
  const rel = relativeKey.replace(/^\/+/, '').replace(/^uploads\//, '');
  const segments = rel.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  const root = path.resolve(isPrivateUploadKey(rel) ? roots.privateRoot : roots.publicRoot);
  const full = path.resolve(root, ...segments);
  return full.startsWith(`${root}${path.sep}`) ? full : null;
}
