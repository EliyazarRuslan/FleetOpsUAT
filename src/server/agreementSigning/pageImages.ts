/**
 * Page previews of a signing's stored original, for the placement dialog and
 * the phone. Extracted once per document and kept in a small in-memory LRU.
 */
import { createHash } from 'node:crypto';
import { getReadPool } from '@/lib/db';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';
import { extractPageImages, inspectPdf, type PdfInspection } from './scan';
import { getById } from './store';
import type { SigningRow } from './types';

const MAX_ENTRIES = 50;
const PREVIEW_WIDTH = 800;
const images = new Map<string, Buffer>();
const inflight = new Map<string, Promise<Buffer[]>>();

type PageInfo = Extract<PdfInspection, { ok: true }>['pages'][number];

function remember(key: string, image: Buffer) {
  images.delete(key);
  images.set(key, image);
  while (images.size > MAX_ENTRIES) images.delete(images.keys().next().value as string);
}

function recall(key: string): Buffer | undefined {
  const hit = images.get(key);
  if (hit) remember(key, hit);
  return hit;
}

/** Test hook. */
export function resetPageImageCache(): void {
  images.clear();
  inflight.clear();
}

/** The stored original, refused if it no longer matches the hash taken at upload. */
export async function loadSigningOriginal(signingId: string): Promise<Uint8Array> {
  const row = await getById(await getReadPool(), signingId);
  if (!row) throw new Error(`Signing ${signingId} not found`);
  return readVerifiedOriginal(row);
}

/** Reads a row's original and refuses it if it no longer matches the upload hash. */
export async function readVerifiedOriginal(
  row: Pick<SigningRow, 'id' | 'originalUrl' | 'originalSha256'>,
): Promise<Uint8Array> {
  const signingId = row.id;
  const bytes = await loadUploadBytes(row.originalUrl);
  if (!bytes) throw new Error(`Original for signing ${signingId} could not be read`);
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== row.originalSha256.trim().toLowerCase()) {
    throw new Error(`Original for signing ${signingId} no longer matches its hash`);
  }
  return new Uint8Array(bytes);
}

async function extractAll(signingId: string): Promise<Buffer[]> {
  const pending = inflight.get(signingId);
  if (pending) return pending;
  const work = loadSigningOriginal(signingId)
    .then(bytes => extractPageImages(bytes, PREVIEW_WIDTH))
    .finally(() => inflight.delete(signingId));
  inflight.set(signingId, work);
  return work;
}

/** One-based page preview as JPEG. */
export async function getPageImage(signingId: string, page: number): Promise<Buffer> {
  if (!Number.isInteger(page) || page < 1) throw new RangeError(`Invalid page ${page}`);
  const key = `${signingId}:${page}`;
  const hit = recall(key);
  if (hit) return hit;
  const all = await extractAll(signingId);
  if (page > all.length) throw new RangeError(`Page ${page} is past the end of the document`);
  all.forEach((image, i) => remember(`${signingId}:${i + 1}`, image));
  return all[page - 1];
}

/** Page geometry (points, CropBox, rotation) for placing the signature box. */
export async function getSigningPages(signingId: string): Promise<PageInfo[]> {
  const inspection = await inspectPdf(await loadSigningOriginal(signingId));
  if (!inspection.ok) throw new Error(inspection.message);
  return inspection.pages;
}
