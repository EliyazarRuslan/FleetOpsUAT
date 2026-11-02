// Render, store and read back the signed Settlement Statement (spec
// 2026-10-26 §8). The PDF holds customer data, so it lives in the PRIVATE
// `damage-settlements` upload bucket (src/lib/privateUploads.ts: outside
// public/, never SharePoint, refused by /uploads and /api/media) at
// /uploads/damage-settlements/<assessmentId>/<uuid>.pdf, and is read back
// only for that assessment (a forged or stale url is never opened).
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { putUpload, readUploadByAppUrl } from '@/server/sharepoint/store';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';
import { renderSettlementPdf } from './pdf';
import { buildSettlementLayout, type SettlementPdfInput } from './pdfLayout';

export const SETTLEMENT_BUCKET = 'damage-settlements';

const URL_SHAPE = /^\/uploads\/damage-settlements\/([A-Za-z0-9-]{1,100})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/;

/** A server-issued settlement PDF url inside this assessment's own folder. */
export function isSettlementPdfUrl(url: string | null | undefined, assessmentId: string): url is string {
  const m = typeof url === 'string' ? URL_SHAPE.exec(url) : null;
  return m !== null && m[1] === assessmentId;
}

export interface SettlementPdfDeps {
  loadPhoto: (url: string) => Promise<Buffer | null>;
  store: (relativeKey: string, bytes: Buffer, plate: string) => Promise<string>;
  read: (url: string) => Promise<Buffer | null>;
}

/** Phone photos are large: re-encode for print (≤1200 px, JPEG) so 24 of them stay well under the 10 MB mail cap. */
async function printable(bytes: Buffer | null): Promise<Buffer | null> {
  if (!bytes) return null;
  try {
    return await sharp(bytes).rotate().resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer();
  } catch {
    return bytes; // not decodable here — the renderer tries it once more and skips it
  }
}

const defaultDeps: SettlementPdfDeps = {
  loadPhoto: async (url) => printable(await loadUploadBytes(url)),
  store: async (relativeKey, buffer, plate) => (await putUpload({
    buffer, mimeType: 'application/pdf', category: SETTLEMENT_BUCKET, vehicleNumber: plate, extension: 'pdf', relativeKey,
  })).appUrl,
  read: async (url) => (await readUploadByAppUrl(url))?.buffer ?? null,
};

/** Render the statement (photos loaded in parallel; missing ones skipped) and store it; returns the app url. */
export async function renderAndStoreSettlement(
  assessmentId: string, input: SettlementPdfInput, deps: SettlementPdfDeps = defaultDeps,
): Promise<string> {
  const layout = buildSettlementLayout(input);
  const photos = await Promise.all(layout.photos.map((p) => deps.loadPhoto(p.url).catch((error: unknown) => {
    console.error('[damage-settlement-pdf] photo could not be loaded:', error);
    return null;
  })));
  const bytes = Buffer.from(await renderSettlementPdf(layout, photos));
  const url = await deps.store(`${SETTLEMENT_BUCKET}/${assessmentId}/${randomUUID()}.pdf`, bytes, input.vehicleNumber);
  if (!isSettlementPdfUrl(url, assessmentId)) throw new Error(`[damage-settlement-pdf] unexpected stored url ${url}`);
  return url;
}

/** The stored PDF bytes, or null when the url is not this assessment's or the file is gone. */
export async function readSettlementPdf(
  assessmentId: string, pdfUrl: string | null, deps: Pick<SettlementPdfDeps, 'read'> = defaultDeps,
): Promise<Buffer | null> {
  if (!isSettlementPdfUrl(pdfUrl, assessmentId)) return null;
  return deps.read(pdfUrl);
}
