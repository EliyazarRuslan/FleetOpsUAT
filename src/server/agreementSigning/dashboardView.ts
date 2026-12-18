/** What the dashboard may see of a signing: no hashes, no raw ID note, no signature image URL. */
import { defaultBox, storedBox, type Box } from './defaultBox';
import { maskNric } from './format';
import { getSigningPages } from './pageImages';
import type { SigningRow } from './types';

export type SigningView = ReturnType<typeof signingView>;

function boxOf(row: SigningRow): Box | null {
  const { boxX, boxY, boxW, boxH } = row;
  if (boxX === null || boxY === null || boxW === null || boxH === null) return null;
  return { x: Number(boxX), y: Number(boxY), w: Number(boxW), h: Number(boxH) };
}

export function signingView(row: SigningRow) {
  const signed = row.status === 'signed' || (row.status === 'voided' && !!row.signerName);
  return {
    id: row.id,
    status: row.status,
    stampStatus: row.stampStatus,
    originalUrl: row.originalUrl,
    originalFilename: row.originalFilename,
    pageCount: row.pageCount,
    signPage: row.signPage,
    box: boxOf(row),
    signerName: row.signerName,
    signerDesignation: row.signerDesignation,
    signerId: signed
      ? maskNric(row.signerNoNric ? { noNric: true, idNote: row.signerIdNote ?? '' } : { last4: row.signerNricLast4 ?? '' })
      : null,
    witnessName: row.witnessName,
    signedAt: signed ? (row.signedAtDevice ?? row.receivedAt) : null,
    signedUrl: row.signedUrl,
    unableReason: row.unableReason,
    unableNote: row.unableNote,
    voidReason: row.voidReason,
    voidedAt: row.voidedAt,
    replacedById: row.replacedById,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** The Hirer box sits on the upright (displayed) page; store it in unrotated CropBox space. */
function defaultStoredBox({ width, height, rotate }: { width: number; height: number; rotate: number }): Box {
  const quarter = rotate === 90 || rotate === 270;
  const display = quarter ? { width: height, height: width } : { width, height };
  return storedBox(defaultBox(display), width, height, rotate);
}

/** Page geometry, preview URLs and the default Hirer box (last page) for the placement dialog. */
export async function placementFor(jobId: string, row: SigningRow) {
  const pages = await getSigningPages(row.id);
  const last = pages[pages.length - 1];
  const base = `/api/detailing/${encodeURIComponent(jobId)}/agreement-signing/pages`;
  return {
    pages,
    // Versioned by signing so a cached preview of a cancelled or replaced PDF is never reused.
    pageImageUrls: pages.map((_, i) => `${base}/${i + 1}?v=${encodeURIComponent(row.id)}`),
    defaultSignPage: pages.length,
    defaultBox: defaultStoredBox(last),
  };
}
