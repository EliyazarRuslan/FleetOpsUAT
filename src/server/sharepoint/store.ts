/**
 * SharePoint-primary upload helper.
 *
 * When SHAREPOINT_ENABLED=true, bytes go to SharePoint under
 *   FleetOps/{vehicleNumber|_unlinked}/{category}/{filename}
 * and a mapping row links the app-relative URL for in-app viewing.
 *
 * When disabled, falls back to writing under public/uploads (or a caller-
 * supplied local writer) so UAT can run without Graph permissions.
 */
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import {
  isSharePointEnabled,
  sharePointRootFolder,
  uploadFile,
  moveItem,
  downloadFile,
} from './client';
import {
  insertSharePointMapping,
  findSharePointByAppUrl,
  normalizeAppUrl,
  updateSharePointMappingVehicle,
} from './mapping';

const UNLINKED = '_unlinked';

/** Sanitize a plate or folder segment for SharePoint path use. */
export function sanitizeVehicleFolder(vehicleNumber: string | null | undefined): string {
  const raw = (vehicleNumber ?? '').trim().toUpperCase();
  if (!raw) return UNLINKED;
  const cleaned = raw.replace(/[^A-Z0-9_-]/g, '');
  return cleaned || UNLINKED;
}

export function sanitizeCategory(category: string): string {
  const cleaned = category.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  return cleaned || 'misc';
}

function uploadsRoot(): string {
  if (process.env.UPLOADS_ROOT) return path.resolve(process.env.UPLOADS_ROOT);
  return path.join(process.cwd(), 'public', 'uploads');
}

export interface PutUploadArgs {
  buffer: Buffer;
  mimeType: string;
  /** Logical bucket: detailing, mobile-photos, claim-photos, voucher-forms, … */
  category: string;
  vehicleNumber?: string | null;
  /** Extension without dot, e.g. jpg / pdf */
  extension: string;
  /**
   * Preferred app-relative URL path AFTER /uploads/, e.g.
   * `claim-photos/abc/uuid.jpg`. When omitted, uses
   * `{category}/{vehicleFolder}/{uuid}.{ext}`.
   */
  relativeKey?: string;
  /**
   * Full app URL to store in the mapping / return to callers.
   * Defaults to `/uploads/{relativeKey}`.
   * Use `/api/uploads/{id}` for Photo-row attachments.
   */
  appUrl?: string;
}

export interface PutUploadResult {
  appUrl: string;
  driveItemId: string | null;
  webUrl: string | null;
  storedInSharePoint: boolean;
}

function buildRelativeKey(args: PutUploadArgs, vehicleFolder: string, filename: string): string {
  if (args.relativeKey?.trim()) {
    return args.relativeKey.replace(/^\/+/, '').replace(/^uploads\//, '');
  }
  return `${sanitizeCategory(args.category)}/${vehicleFolder}/${filename}`;
}

/**
 * Store an upload. SharePoint when enabled; otherwise public/uploads.
 * Always returns an app-relative URL suitable for existing XSS allowlists.
 */
export async function putUpload(args: PutUploadArgs): Promise<PutUploadResult> {
  const vehicleFolder = sanitizeVehicleFolder(args.vehicleNumber);
  const category = sanitizeCategory(args.category);
  const ext = args.extension.replace(/^\./, '') || 'bin';
  const filename = `${randomUUID()}.${ext}`;
  const relativeKey = buildRelativeKey(args, vehicleFolder, filename);
  const appUrl = normalizeAppUrl(args.appUrl ?? `/uploads/${relativeKey}`);

  if (isSharePointEnabled()) {
    const folderSegments = [
      sharePointRootFolder(),
      vehicleFolder,
      category,
    ];
    // Prefer the leaf folder from relativeKey when it nests deeper
    // (e.g. claim-photos/<claimId>/file → category claim-photos, subfolder claimId).
    const relParts = relativeKey.split('/').filter(Boolean);
    // Drop filename; keep intermediate segments after category when present.
    const withoutFile = relParts.slice(0, -1);
    const spFolder =
      withoutFile.length > 0
        ? [sharePointRootFolder(), vehicleFolder, ...withoutFile]
        : folderSegments;

    const uploaded = await uploadFile(
      spFolder,
      path.basename(relativeKey) || filename,
      args.buffer,
      args.mimeType,
    );
    await insertSharePointMapping({
      appUrl,
      driveItemId: uploaded.id,
      webUrl: uploaded.webUrl || null,
      vehicleNumber: vehicleFolder === UNLINKED ? null : vehicleFolder,
      category,
      contentType: args.mimeType,
    });
    return {
      appUrl,
      driveItemId: uploaded.id,
      webUrl: uploaded.webUrl || null,
      storedInSharePoint: true,
    };
  }

  // Local fallback
  const diskPath = path.join(uploadsRoot(), relativeKey);
  await fs.mkdir(path.dirname(diskPath), { recursive: true });
  await fs.writeFile(diskPath, args.buffer);
  return {
    appUrl,
    driveItemId: null,
    webUrl: null,
    storedInSharePoint: false,
  };
}

/**
 * Read bytes for an app URL — SharePoint mapping first, then local disk under
 * public/uploads for `/uploads/…` paths.
 */
export async function readUploadByAppUrl(appUrl: string): Promise<{
  buffer: Buffer;
  contentType: string;
} | null> {
  const normalized = normalizeAppUrl(appUrl);
  const mapped = await findSharePointByAppUrl(normalized);
  if (mapped) {
    const file = await downloadFile(mapped.driveItemId);
    return {
      buffer: file.buffer,
      contentType: mapped.contentType || file.contentType,
    };
  }

  if (normalized.startsWith('/uploads/')) {
    const rel = normalized.slice('/uploads/'.length);
    const diskPath = path.join(uploadsRoot(), ...rel.split('/').filter(Boolean));
    try {
      const buffer = await fs.readFile(diskPath);
      const ext = path.extname(diskPath).toLowerCase();
      const contentType =
        {
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.png': 'image/png',
          '.gif': 'image/gif',
          '.webp': 'image/webp',
          '.heic': 'image/heic',
          '.heif': 'image/heif',
          '.pdf': 'application/pdf',
        }[ext] || 'application/octet-stream';
      return { buffer, contentType };
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * When a plate becomes known for an `_unlinked` upload, move the SharePoint
 * item into FleetOps/{plate}/… and update the mapping.
 */
export async function rehomeUploadToVehicle(
  appUrl: string,
  vehicleNumber: string,
  category: string,
): Promise<void> {
  if (!isSharePointEnabled()) return;
  const plate = sanitizeVehicleFolder(vehicleNumber);
  if (plate === UNLINKED) return;

  const normalized = normalizeAppUrl(appUrl);
  const mapped = await findSharePointByAppUrl(normalized);
  if (!mapped) return;
  if (mapped.vehicleNumber && mapped.vehicleNumber === plate) return;

  const cat = sanitizeCategory(category || mapped.category);
  const moved = await moveItem(mapped.driveItemId, [
    sharePointRootFolder(),
    plate,
    cat,
  ]);
  await updateSharePointMappingVehicle(normalized, plate, moved.id, moved.webUrl || null);
}

/**
 * Store under FILE_STORAGE_ROOT-style paths (runner, inspections, photos/…).
 * When SharePoint is enabled, uploads to SP and maps `/api/files/{subPath}`.
 * When disabled, uses local saveFile.
 */
export async function putStorageFile(args: {
  buffer: Buffer;
  mimeType: string;
  category: string;
  vehicleNumber?: string | null;
  /** Relative path under FILE_STORAGE_ROOT, e.g. photos/detailing/abc.jpg */
  subPath: string;
  /** Extra app URL to map (e.g. /api/uploads/{photoId}) after photo row exists */
  extraAppUrl?: string;
}): Promise<{ subPath: string; storedInSharePoint: boolean; driveItemId: string | null }> {
  const category = sanitizeCategory(args.category);
  const vehicleFolder = sanitizeVehicleFolder(args.vehicleNumber);
  const filename = path.basename(args.subPath);
  const filesUrl = normalizeAppUrl(`/api/files/${args.subPath.replace(/^\/+/, '')}`);

  if (isSharePointEnabled()) {
    const uploaded = await uploadFile(
      [sharePointRootFolder(), vehicleFolder, category],
      filename,
      args.buffer,
      args.mimeType,
    );
    await insertSharePointMapping({
      appUrl: filesUrl,
      driveItemId: uploaded.id,
      webUrl: uploaded.webUrl || null,
      vehicleNumber: vehicleFolder === UNLINKED ? null : vehicleFolder,
      category,
      contentType: args.mimeType,
    });
    await insertSharePointMapping({
      appUrl: normalizeAppUrl(`storage:${args.subPath}`),
      driveItemId: uploaded.id,
      webUrl: uploaded.webUrl || null,
      vehicleNumber: vehicleFolder === UNLINKED ? null : vehicleFolder,
      category,
      contentType: args.mimeType,
    });
    if (args.extraAppUrl) {
      await insertSharePointMapping({
        appUrl: normalizeAppUrl(args.extraAppUrl),
        driveItemId: uploaded.id,
        webUrl: uploaded.webUrl || null,
        vehicleNumber: vehicleFolder === UNLINKED ? null : vehicleFolder,
        category,
        contentType: args.mimeType,
      });
    }
    return {
      subPath: args.subPath,
      storedInSharePoint: true,
      driveItemId: uploaded.id,
    };
  }

  const { saveFile } = await import('@/lib/file-storage');
  await saveFile(args.subPath, args.buffer);
  return {
    subPath: args.subPath,
    storedInSharePoint: false,
    driveItemId: null,
  };
}

/** Attach an additional app URL to an existing drive item mapping. */
export async function mapExtraAppUrl(args: {
  driveItemId: string;
  appUrl: string;
  webUrl?: string | null;
  vehicleNumber?: string | null;
  category: string;
  contentType?: string | null;
}): Promise<void> {
  const vehicleFolder = sanitizeVehicleFolder(args.vehicleNumber);
  await insertSharePointMapping({
    appUrl: normalizeAppUrl(args.appUrl),
    driveItemId: args.driveItemId,
    webUrl: args.webUrl ?? null,
    vehicleNumber: vehicleFolder === UNLINKED ? null : vehicleFolder,
    category: sanitizeCategory(args.category),
    contentType: args.contentType ?? null,
  });
}
