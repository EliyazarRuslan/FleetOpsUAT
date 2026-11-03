// Staff uploads for incident cases (spec 2026-10-23 §3.5, §5): statement and
// case attachments, sketches and office-drawn signatures. Same refused
// accident bucket and storage rules as mobile (../mobile/files.ts); the key
// is scoped by the staff user (`u<userId>`) and a server-minted id, since the
// web has no offline replay to dedupe.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { ACCIDENT_UPLOAD_BUCKET, isAccidentUploadUrl } from '@/lib/accidents/uploads';
import { storageKeyFor } from '@/app/api/mobile/photos/storageKey';
import { putUpload } from '@/server/sharepoint/store';
import { sha256Hex } from '@/server/vehicleVoucherForms/signatureIntegrity';
import { AccidentError } from '../errors';
import { storeAccidentFile, type StoredFile, type StoredKind } from '../mobile/files';

export const staffOwner = (userId: number): string => `u${userId}`;

export interface StaffFileInput {
  /** Report id for statement files, case id for case-level attachments (a key segment only). */
  scopeId: string;
  userId: number;
  kind: StoredKind;
  bytes: Buffer;
  mime: string;
  plate: string;
  inspector: string;
}

export function storeStaffFile(input: StaffFileInput): Promise<StoredFile> {
  return storeAccidentFile({
    reportId: input.scopeId, ownerId: staffOwner(input.userId), clientFileId: randomUUID(), kind: input.kind,
    bytes: input.bytes, mime: input.mime, plate: input.plate, inspector: input.inspector, gps: null,
  });
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SIGNATURE_MAX_BYTES = 1024 * 1024;

export const isPng = (bytes: Buffer): boolean => bytes.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC);

/** A pad signature (PNG), metadata stripped, stored in the accident bucket; returns its url + SHA-256 of the stored bytes. */
export async function storeSignaturePng(reportId: string, userId: number, bytes: Buffer, plate: string): Promise<{ url: string; sha256: string }> {
  if (bytes.length === 0 || bytes.length > SIGNATURE_MAX_BYTES || !isPng(bytes)) {
    throw new AccidentError('INVALID', 'The signature must be a PNG drawn on the pad');
  }
  let clean: Buffer;
  try {
    clean = await sharp(bytes, { limitInputPixels: 4_000_000 }).png().toBuffer();
  } catch {
    throw new AccidentError('INVALID', 'The signature image could not be read');
  }
  const key = storageKeyFor(`${ACCIDENT_UPLOAD_BUCKET}/${reportId}`, staffOwner(userId), randomUUID(), 'png');
  const stored = await putUpload({
    buffer: clean, mimeType: 'image/png', extension: 'png', category: ACCIDENT_UPLOAD_BUCKET, vehicleNumber: plate || null,
    relativeKey: key.relativeKey, sharePointFileName: key.sharePointFileName,
  });
  if (!isAccidentUploadUrl(stored.appUrl)) throw new Error(`[accidents] signature stored at an unexpected url: ${stored.appUrl}`);
  return { url: stored.appUrl, sha256: sha256Hex(clean) };
}
