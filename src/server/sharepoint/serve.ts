/**
 * Shared serve helper: resolve an app URL or storage subPath to bytes,
 * preferring SharePoint mapping then local disk.
 */
import path from 'node:path';
import { readFile as readStorageFile, fileExists } from '@/lib/file-storage';
import { findSharePointByAppUrl, normalizeAppUrl } from './mapping';
import { downloadFile, isSharePointEnabled } from './client';
import { readUploadByAppUrl } from './store';

export async function resolveServedBytes(opts: {
  /** App-relative URL e.g. /uploads/a/b.jpg or /api/uploads/xyz or /api/files/runner/... */
  appUrl?: string;
  /** FILE_STORAGE_ROOT relative path (runner/…, photos/…, inspections/…) */
  storageSubPath?: string;
}): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (opts.appUrl) {
    const normalized = normalizeAppUrl(opts.appUrl);
    const fromUpload = await readUploadByAppUrl(normalized);
    if (fromUpload) return fromUpload;

    // /api/files/<subPath> → treat remainder as storage key + mapping
    if (normalized.startsWith('/api/files/')) {
      const sub = normalized.slice('/api/files/'.length);
      const mapped = await findSharePointByAppUrl(normalized);
      if (mapped) {
        const file = await downloadFile(mapped.driveItemId);
        return {
          buffer: file.buffer,
          contentType: mapped.contentType || file.contentType,
        };
      }
      if (await fileExists(sub)) {
        const buffer = await readStorageFile(sub);
        const ext = path.extname(sub).toLowerCase();
        return { buffer, contentType: mimeFromExt(ext) };
      }
    }

    if (normalized.startsWith('/api/uploads/')) {
      const mapped = await findSharePointByAppUrl(normalized);
      if (mapped) {
        const file = await downloadFile(mapped.driveItemId);
        return {
          buffer: file.buffer,
          contentType: mapped.contentType || file.contentType,
        };
      }
    }
  }

  if (opts.storageSubPath) {
    const asFilesUrl = normalizeAppUrl(`/api/files/${opts.storageSubPath.replace(/^\/+/, '')}`);
    const mapped = await findSharePointByAppUrl(asFilesUrl);
    if (mapped) {
      const file = await downloadFile(mapped.driveItemId);
      return {
        buffer: file.buffer,
        contentType: mapped.contentType || file.contentType,
      };
    }
    // Also try mapping keyed by bare storage path (legacy helper inserts)
    const bareMapped = await findSharePointByAppUrl(
      normalizeAppUrl(`storage:${opts.storageSubPath}`),
    );
    if (bareMapped) {
      const file = await downloadFile(bareMapped.driveItemId);
      return {
        buffer: file.buffer,
        contentType: bareMapped.contentType || file.contentType,
      };
    }
    if (await fileExists(opts.storageSubPath)) {
      const buffer = await readStorageFile(opts.storageSubPath);
      return {
        buffer,
        contentType: mimeFromExt(path.extname(opts.storageSubPath).toLowerCase()),
      };
    }
  }

  // When SP enabled but nothing found — avoid pretending local exists.
  if (isSharePointEnabled() && !opts.storageSubPath && !opts.appUrl) return null;
  return null;
}

function mimeFromExt(ext: string): string {
  return (
    {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.heic': 'image/heic',
      '.heif': 'image/heif',
      '.pdf': 'application/pdf',
      '.svg': 'image/svg+xml',
    }[ext] || 'application/octet-stream'
  );
}

export function responseHeadersFor(
  contentType: string,
  bufferLength: number,
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': String(bufferLength),
    'Cache-Control': 'private, max-age=86400',
  };
  if (contentType === 'application/pdf' || contentType.endsWith('/pdf')) {
    headers['Content-Disposition'] = 'inline';
  }
  return headers;
}
