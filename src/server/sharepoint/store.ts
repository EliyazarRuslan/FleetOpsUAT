/**
 * SharePoint-primary upload helper.
 *
 * When SHAREPOINT_ENABLED=true, bytes go to SharePoint under
 *   FleetOps/{vehicleNumber|_unlinked}/{category}/{filename}
 * and a mapping row links the app-relative URL for in-app viewing.
 *
 * When disabled, falls back to writing under public/uploads so UAT can run
 * without Graph permissions. Private buckets such as accident-reports always
 * use the private uploads root (outside public/), SharePoint on or off.
 */
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isPrivateUploadKey, uploadDiskPath } from '@/lib/privateUploads';
import {
  isSharePointEnabled,
  sharePointRootFolder,
  uploadFile,
  moveItem,
  downloadFile,
  deleteDriveItem,
} from './client';
import {
  insertSharePointMapping,
  findSharePointByAppUrl,
  normalizeAppUrl,
  updateSharePointMappingVehicle,
  deleteSharePointMapping,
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

/** SharePoint folder under the document library root. Creates on upload. */
export function sharePointFolderSegments(
  vehicleNumber: string | null | undefined,
  category: string,
): string[] {
  return [sharePointRootFolder(), sanitizeVehicleFolder(vehicleNumber), sanitizeCategory(category)];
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
  /**
   * Filename to use INSIDE SharePoint, overriding `relativeKey`'s basename.
   * SharePoint's layout is flat per category — always
   * `FleetOps/{plate|_unlinked}/{category}/` — so a `relativeKey` that
   * disambiguates via nested directories (e.g. a per-uploader subfolder)
   * would collapse to a shared basename there. Callers that rely on the
   * nesting for uniqueness must fold the same distinction into this name.
   */
  sharePointFileName?: string;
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
 *
 * OVERWRITE SEMANTICS — relied on by callers that pass a DETERMINISTIC
 * `relativeKey` (e.g. `/api/mobile/photos`, which derives the filename from
 * the device's `clientPhotoId` so a replayed upload is idempotent):
 *  - local disk: `fs.writeFile` truncates an existing file at the same path.
 *  - SharePoint, ≤4 MB: a PUT to `…:/content` replaces the item in place.
 *    Note SharePoint is FLAT per category, so a nested `relativeKey` does not
 *    nest there — see {@link PutUploadArgs.sharePointFileName}.
 *  - SharePoint, >4 MB: the chunked upload session uses
 *    `conflictBehavior: 'rename'`, so a repeat lands beside the original as
 *    `name 1.ext` and the mapping (a MERGE on `app_url`) repoints to it,
 *    orphaning the first copy. Harmless for correctness — the app URL and the
 *    DB row stay single — but it does leave a stray large file.
 */
export async function putUpload(args: PutUploadArgs): Promise<PutUploadResult> {
  const vehicleFolder = sanitizeVehicleFolder(args.vehicleNumber);
  const category = sanitizeCategory(args.category);
  const ext = args.extension.replace(/^\./, '') || 'bin';
  const filename = `${randomUUID()}.${ext}`;
  const relativeKey = buildRelativeKey(args, vehicleFolder, filename);
  const appUrl = normalizeAppUrl(args.appUrl ?? `/uploads/${relativeKey}`);

  // Private buckets (accident statements: full NRIC, IC / licence scans,
  // signatures) never go to SharePoint — anyone on the site could open them
  // there, outside reveal-nric and its audit trail.
  if (isSharePointEnabled() && !isPrivateUploadKey(relativeKey)) {
    // Always FleetOps/{plate|_unlinked}/{category}/ — relativeKey is the
    // app URL only (it still uses breakdown-photos/unlinked/ for allowlists).
    const uploaded = await uploadFile(
      sharePointFolderSegments(args.vehicleNumber, category),
      args.sharePointFileName?.trim() || path.basename(relativeKey) || filename,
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

  // Local fallback (private buckets land outside public/ — lib/privateUploads.ts)
  const diskPath = uploadDiskPath(relativeKey);
  if (!diskPath) throw new Error(`[putUpload] refused upload key outside its root: ${relativeKey}`);
  await fs.mkdir(path.dirname(diskPath), { recursive: true });
  await fs.writeFile(diskPath, args.buffer);
  return {
    appUrl,
    driveItemId: null,
    webUrl: null,
    storedInSharePoint: false,
  };
}

type UploadBytes = { buffer: Buffer; contentType: string };

async function readMappedUpload(normalized: string): Promise<UploadBytes | null> {
  const mapped = await findSharePointByAppUrl(normalized);
  if (!mapped) return null;
  const file = await downloadFile(mapped.driveItemId);
  return {
    buffer: file.buffer,
    contentType: mapped.contentType || file.contentType,
  };
}

async function readLocalUpload(normalized: string): Promise<UploadBytes | null> {
  if (!normalized.startsWith('/uploads/')) return null;
  const diskPath = uploadDiskPath(normalized.slice('/uploads/'.length));
  if (!diskPath) return null;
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

/**
 * Delete one upload: its SharePoint file (to the site recycle bin) and mapping
 * row, else the file on disk. 'missing' when there was nothing to delete or
 * the path would leave the uploads roots. Used by the detailing purge script.
 */
export async function removeUpload(appUrl: string): Promise<'sharepoint' | 'disk' | 'missing'> {
  const normalized = normalizeAppUrl(appUrl);
  const mapped = await findSharePointByAppUrl(normalized);
  if (mapped) {
    await deleteDriveItem(mapped.driveItemId);
    await deleteSharePointMapping(normalized);
    return 'sharepoint';
  }
  if (!normalized.startsWith('/uploads/')) return 'missing';
  const diskPath = uploadDiskPath(normalized.slice('/uploads/'.length));
  if (!diskPath) return 'missing';
  try {
    await fs.unlink(diskPath);
    return 'disk';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing';
    throw error;
  }
}

/**
 * Read bytes for an app URL — SharePoint mapping first, then local disk under
 * public/uploads for `/uploads/…` paths. Private buckets are the reverse:
 * putUpload keeps them on disk, so the disk copy wins over any mapping left
 * from before that rule.
 */
export async function readUploadByAppUrl(appUrl: string): Promise<UploadBytes | null> {
  const normalized = normalizeAppUrl(appUrl);
  if (normalized.startsWith('/uploads/') && isPrivateUploadKey(normalized.slice('/uploads/'.length))) {
    return (await readLocalUpload(normalized)) ?? readMappedUpload(normalized);
  }
  return (await readMappedUpload(normalized)) ?? readLocalUpload(normalized);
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
      sharePointFolderSegments(args.vehicleNumber, category),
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
