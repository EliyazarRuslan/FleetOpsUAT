import crypto from 'node:crypto';
import { readFile, deleteFile } from './file-storage';

export type PhotoKind =
  | 'EXPENSE_VEH'
  | 'EXPENSE_RPL'
  | 'CHECKLIST_FRONT'
  | 'CHECKLIST_BACK';

export const PHOTO_KINDS: PhotoKind[] = [
  'EXPENSE_VEH',
  'EXPENSE_RPL',
  'CHECKLIST_FRONT',
  'CHECKLIST_BACK',
];

export type StorageType = 'LOCAL' | 'ONEDRIVE';

export interface PhotoPutResult {
  storagePath: string;
  storageType: StorageType;
  sizeBytes: number;
  mimeType: string;
}

export interface PhotoStore {
  put(
    jobId: string,
    token: string,
    kind: PhotoKind,
    buffer: Buffer,
    mimeType: string,
    vehicleNumber?: string | null,
  ): Promise<PhotoPutResult>;
  get(storagePath: string): Promise<Buffer>;
  remove(storagePath: string): Promise<void>;
  type(): StorageType;
}

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_MIMES = new Set(Object.keys(EXT_BY_MIME));

class LocalDiskStore implements PhotoStore {
  type(): StorageType {
    return 'LOCAL';
  }

  async put(
    jobId: string,
    token: string,
    kind: PhotoKind,
    buffer: Buffer,
    mimeType: string,
    vehicleNumber?: string | null,
  ): Promise<PhotoPutResult> {
    const ext = EXT_BY_MIME[mimeType] ?? 'bin';
    const id = crypto.randomBytes(8).toString('hex');
    const safeJob = jobId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const tokenPrefix = token.slice(0, 8).replace(/[^a-zA-Z0-9_-]/g, '_');
    const subPath = `runner/${safeJob}/${tokenPrefix}/${kind}-${id}.${ext}`;
    const { putStorageFile } = await import('@/server/sharepoint/store');
    await putStorageFile({
      buffer,
      mimeType,
      category: 'runner',
      vehicleNumber: vehicleNumber ?? null,
      subPath,
    });
    return {
      storagePath: subPath,
      storageType: 'LOCAL',
      sizeBytes: buffer.length,
      mimeType,
    };
  }

  async get(storagePath: string): Promise<Buffer> {
    const { resolveServedBytes } = await import('@/server/sharepoint/serve');
    const resolved = await resolveServedBytes({ storageSubPath: storagePath });
    if (resolved) return resolved.buffer;
    return readFile(storagePath);
  }

  async remove(storagePath: string): Promise<void> {
    return deleteFile(storagePath);
  }
}

class OneDriveStore implements PhotoStore {
  type(): StorageType {
    return 'ONEDRIVE';
  }
  async put(): Promise<PhotoPutResult> {
    throw new Error('OneDriveStore not implemented — set PHOTO_STORE=local for now');
  }
  async get(): Promise<Buffer> {
    throw new Error('OneDriveStore not implemented');
  }
  async remove(): Promise<void> {
    throw new Error('OneDriveStore not implemented');
  }
}

let cached: PhotoStore | null = null;

export function getPhotoStore(): PhotoStore {
  if (cached) return cached;
  const kind = (process.env.PHOTO_STORE || 'local').toLowerCase();
  cached = kind === 'onedrive' ? new OneDriveStore() : new LocalDiskStore();
  return cached;
}
