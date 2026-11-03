// Storing a statement's files (spec 2026-10-23 §3.5, §4 steps 5–6). Every
// file lands under the refused accident bucket at a deterministic,
// owner-scoped key (`accident-reports/<reportId>/<owner>/<clientFileId>.<ext>`)
// so an offline replay overwrites the same bytes instead of adding a file.
//   PHOTO      — the condition-photo stamp (SERVER clock · GPS · plate · CCR),
//                metadata stripped; the untouched original kept as `.orig.*`.
//   documents  — images re-encoded to JPEG (EXIF / GPS stripped); PDFs kept
//                as-is after a magic-byte check.
//   sketch     — PNG (drawn on the grid) or a photo of a paper sketch, re-encoded.
// Every image is sniffed first (sharp metadata, not the declared type): only
// JPEG, PNG, WebP and HEIF are accepted — anything else is UnsupportedImageError (415).
import sharp from 'sharp';
import { ACCIDENT_UPLOAD_BUCKET, isAccidentUploadUrl } from '@/lib/accidents/uploads';
import { IMAGE_MAX_BYTES } from '@/lib/mediaKind';
import { putUpload } from '@/server/sharepoint/store';
import { stampConditionPhoto, UnsupportedImageError, type StampGps } from '@/server/vehicleCondition/stamp';
import { storageKeyFor } from '@/app/api/mobile/photos/storageKey';
import { AccidentError } from '../errors';

export type StoredKind = 'PHOTO' | 'DOCUMENT' | 'SKETCH';

export interface StoreFileInput {
  reportId: string;
  ownerId: string;
  clientFileId: string;
  kind: StoredKind;
  bytes: Buffer;
  mime: string;
  plate: string;
  inspector: string;
  gps: StampGps | null;
}

export interface StoredFile {
  url: string;
  contentType: string;
  extension: string;
}

const PDF_MAGIC = Buffer.from('%PDF-');
const INPUT_PIXEL_LIMIT = 40_000_000;

export const isPdf = (bytes: Buffer): boolean => bytes.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC);

async function put(input: StoreFileInput, buffer: Buffer, mimeType: string, extension: string): Promise<string> {
  const key = storageKeyFor(`${ACCIDENT_UPLOAD_BUCKET}/${input.reportId}`, input.ownerId, input.clientFileId, extension);
  const stored = await putUpload({
    buffer, mimeType, extension, category: ACCIDENT_UPLOAD_BUCKET, vehicleNumber: input.plate || null,
    relativeKey: key.relativeKey, sharePointFileName: key.sharePointFileName,
  });
  if (!isAccidentUploadUrl(stored.appUrl)) throw new Error(`[accidents] upload produced an unexpected url: ${stored.appUrl}`);
  return stored.appUrl;
}

/** Rotate per EXIF, strip all metadata, JPEG (or PNG for a drawn sketch). */
async function reencode(bytes: Buffer, png: boolean): Promise<Buffer> {
  try {
    const img = sharp(bytes, { limitInputPixels: INPUT_PIXEL_LIMIT }).rotate().resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true });
    return await (png ? img.png() : img.jpeg({ quality: 82 })).toBuffer();
  } catch {
    throw new UnsupportedImageError('This file is not an image this server can read');
  }
}

const ACCEPTED_FORMATS: ReadonlySet<string> = new Set(['jpeg', 'png', 'webp', 'heif']);

/** The image's real format from its bytes; UnsupportedImageError for anything outside ACCEPTED_FORMATS. */
async function sniffImage(bytes: Buffer): Promise<string> {
  let format: string | undefined;
  try {
    format = (await sharp(bytes, { limitInputPixels: INPUT_PIXEL_LIMIT }).metadata()).format;
  } catch {
    format = undefined;
  }
  if (!format || !ACCEPTED_FORMATS.has(format)) {
    throw new UnsupportedImageError('Use a JPEG, PNG, WebP or HEIC photo');
  }
  return format;
}

async function storePhoto(input: StoreFileInput): Promise<StoredFile> {
  const stamp = await stampConditionPhoto(input.bytes, { at: new Date(), gps: input.gps, plate: input.plate, inspector: input.inspector });
  const [url] = await Promise.all([
    put(input, stamp.stamped, stamp.contentType, 'jpg'),
    put(input, stamp.original, stamp.originalContentType, `orig.${stamp.originalExtension}`),
  ]);
  return { url, contentType: stamp.contentType, extension: 'jpg' };
}

async function storeDocument(input: StoreFileInput): Promise<StoredFile> {
  if (input.mime === 'application/pdf') {
    if (!isPdf(input.bytes)) throw new AccidentError('INVALID', 'That file is not a PDF');
    return { url: await put(input, input.bytes, 'application/pdf', 'pdf'), contentType: 'application/pdf', extension: 'pdf' };
  }
  const jpeg = await reencode(input.bytes, false);
  return { url: await put(input, jpeg, 'image/jpeg', 'jpg'), contentType: 'image/jpeg', extension: 'jpg' };
}

async function storeSketch(input: StoreFileInput, format: string): Promise<StoredFile> {
  const png = format === 'png';
  const out = await reencode(input.bytes, png);
  const [mime, ext] = png ? ['image/png', 'png'] : ['image/jpeg', 'jpg'];
  return { url: await put(input, out, mime, ext), contentType: mime, extension: ext };
}

export function checkUploadSize(bytes: number): void {
  if (bytes <= 0) throw new AccidentError('INVALID', 'The file is empty');
  if (bytes > IMAGE_MAX_BYTES) throw new AccidentError('INVALID', `Files must be under ${Math.round(IMAGE_MAX_BYTES / 1024 / 1024)} MB`);
}

export async function storeAccidentFile(input: StoreFileInput): Promise<StoredFile> {
  checkUploadSize(input.bytes.length);
  if (input.kind === 'DOCUMENT' && input.mime === 'application/pdf') return storeDocument(input);
  const format = await sniffImage(input.bytes);
  if (input.kind === 'PHOTO') return storePhoto(input);
  if (input.kind === 'SKETCH') return storeSketch(input, format);
  return storeDocument(input);
}
