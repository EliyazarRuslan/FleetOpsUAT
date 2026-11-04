// Render, store and read back the signed QC Log Summary (spec 2026-11-02 §6).
// The PDF lives only in the PRIVATE `preopen-qc` upload bucket
// (src/lib/privateUploads.ts: outside public/, never SharePoint, refused by
// /uploads and /api/media) at /uploads/preopen-qc/<checkId>/<uuid>.pdf, and is
// read back only for that check (a forged or stale url is never opened).
// Staff fetch it only through GET /api/pre-open/[id]/pdf.
import { randomUUID } from 'node:crypto';
import { printable } from '@/server/damageBilling/settlementPdf';
import { putUpload, readUploadByAppUrl } from '@/server/sharepoint/store';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';
import { renderQcPdf } from './qcPdf';
import { buildQcLayout, type QcLayoutDetail, type QcSigner } from './qcPdfLayout';

export const QC_BUCKET = 'preopen-qc';

const URL_SHAPE = /^\/uploads\/preopen-qc\/([A-Za-z0-9-]{1,100})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/;

/** A server-issued QC PDF url inside this check's own folder. */
export function isQcPdfUrl(url: string | null | undefined, checkId: string): url is string {
  const m = typeof url === 'string' ? URL_SHAPE.exec(url) : null;
  return m !== null && m[1] === checkId;
}

export interface QcPdfInput {
  detail: QcLayoutDetail;
  signer: QcSigner;
}

export interface QcPdfDeps {
  loadPhoto: (url: string) => Promise<Buffer | null>;
  store: (relativeKey: string, bytes: Buffer, plate: string) => Promise<string>;
  read: (url: string) => Promise<Buffer | null>;
}

/** Only the photo selection is read from this layout; the signer is irrelevant to it. */
const SELECTION_SIGNER: QcSigner = { name: '', signedAt: '' };

/**
 * Load the photos the layout selects (walk-around first, up to 12) in
 * parallel and keep only the ones that loaded, in order. The returned detail
 * carries just those photos, so the layout built from it numbers its captions
 * ("Photo 3") to match what is printed; `bytes` is aligned with that layout.
 */
export async function loadQcPhotos(
  detail: QcLayoutDetail, loadPhoto: QcPdfDeps['loadPhoto'],
): Promise<{ detail: QcLayoutDetail; bytes: Buffer[] }> {
  if (!detail.stage1) return { detail, bytes: [] };
  const urls = [...new Set(buildQcLayout(detail, SELECTION_SIGNER).photos.map((p) => p.url))];
  const loaded = await Promise.all(urls.map((url) => loadPhoto(url).catch((error: unknown) => {
    console.error('[preopen-qc-pdf] photo could not be loaded:', error);
    return null;
  })));
  const byUrl = new Map(urls.flatMap((url, i) => (loaded[i] ? [[url, loaded[i]!] as const] : [])));
  const kept: QcLayoutDetail = {
    ...detail,
    stage1: { ...detail.stage1, photos: detail.stage1.photos.filter((p) => byUrl.has(p.url)) },
  };
  const bytes = buildQcLayout(kept, SELECTION_SIGNER).photos.map((p) => byUrl.get(p.url)!);
  return { detail: kept, bytes };
}

const defaultDeps: QcPdfDeps = {
  loadPhoto: async (url) => printable(await loadUploadBytes(url)),
  store: async (relativeKey, buffer, plate) => (await putUpload({
    buffer, mimeType: 'application/pdf', category: QC_BUCKET, vehicleNumber: plate, extension: 'pdf', relativeKey,
  })).appUrl,
  read: async (url) => (await readUploadByAppUrl(url))?.buffer ?? null,
};

/** Render the QC Log Summary (missing photos dropped, the rest renumbered) and store it; returns the app url. */
export async function renderAndStoreQc(
  checkId: string, input: QcPdfInput, deps: QcPdfDeps = defaultDeps,
): Promise<string> {
  const evidence = await loadQcPhotos(input.detail, deps.loadPhoto);
  const layout = buildQcLayout(evidence.detail, input.signer);
  const bytes = Buffer.from(await renderQcPdf(layout, evidence.bytes));
  const url = await deps.store(`${QC_BUCKET}/${checkId}/${randomUUID()}.pdf`, bytes, input.detail.vehicleNumber);
  if (!isQcPdfUrl(url, checkId)) throw new Error(`[preopen-qc-pdf] unexpected stored url ${url}`);
  return url;
}

/** The stored PDF bytes, or null when the url is not this check's or the file is gone. */
export async function readQcPdf(
  checkId: string, pdfUrl: string | null, deps: Pick<QcPdfDeps, 'read'> = defaultDeps,
): Promise<Buffer | null> {
  if (!isQcPdfUrl(pdfUrl, checkId)) return null;
  return deps.read(pdfUrl);
}
