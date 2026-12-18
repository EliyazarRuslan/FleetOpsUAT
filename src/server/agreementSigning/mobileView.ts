/**
 * What the phone sees of a job's signing. The box comes upright (as the page
 * previews are drawn) with the upright page size, so the phone never handles
 * page rotation. Hashes other than the original's and the signature PNG URL
 * stay on the server.
 */
import { sql } from '@/lib/db';
import { displayedBox } from '@/lib/agreementSigning/box';
import { loadAgreements } from '@/server/vehicleCondition/prefillQueries';
import { plateKey } from '@/server/vehicleCondition/prefill';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';
import { sha256Hex } from '@/server/vehicleVoucherForms/signatureIntegrity';
import { getSigningPages } from './pageImages';
import type { SigningRow, SigningStatus, StampStatus } from './types';

type Pool = { request: () => sql.Request };

export interface MobileSigningStatus {
  signingId: string;
  status: SigningStatus;
  stampStatus: StampStatus | null;
  signerName: string | null;
  signedUrl: string | null;
}

export interface MobileSigningView extends MobileSigningStatus {
  originalSha256: string;
  pageCount: number;
  signPage: number | null;
  /** Upright page points, origin bottom left of the sign page. */
  box: { x: number; y: number; w: number; h: number } | null;
  pageWidth: number | null;
  pageHeight: number | null;
  pageImageUrls: string[];
  prefill: { name: string; emails: string[] };
  canSign: boolean;
}

export interface SigningPrefill { name: string; emails: string[]; plate: string | null }

/** Statuses the phone works with; `placing` is still on the desk. */
const PHONE_STATUSES: ReadonlySet<SigningStatus> = new Set(['awaiting', 'signed', 'unable']);
export const phoneSees = (row: SigningRow | null): row is SigningRow => !!row && PHONE_STATUSES.has(row.status);

const EMAIL = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]+$/;
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export const mobileBase = (jobId: string) => `/api/mobile/assignments/${encodeURIComponent(jobId)}/agreement-signing`;

export function mobileStatus(row: SigningRow): MobileSigningStatus {
  const stamped = row.status === 'signed' && row.stampStatus === 'done' && !!row.signedUrl;
  return {
    signingId: row.id,
    status: row.status,
    stampStatus: row.stampStatus,
    signerName: row.status === 'signed' ? row.signerName : null,
    signedUrl: stamped ? `${mobileBase(row.jobId)}/signed?v=${encodeURIComponent(row.id)}` : null,
  };
}

/** Name from the job's customer name; emails: the job's email, then the plate's active agreement customer. */
export async function loadSigningPrefill(pool: Pool, jobId: string): Promise<SigningPrefill> {
  const res = await pool.request().input('id', sql.NVarChar(100), jobId)
    .query<Record<string, unknown>>('SELECT TOP 1 username, user_email, vehicle_number FROM fc_detailing_jobs WHERE id = @id');
  const job = res.recordset[0] ?? {};
  const plate = text(job.vehicle_number) || null;
  const emails = [text(job.user_email)];
  if (plate) {
    try {
      emails.push(text((await loadAgreements(pool, [plate])).get(plateKey(plate))?.customerEmail));
    } catch (error) {
      console.error('[agreement-signing] prefill agreement email lookup failed', jobId, error);
    }
  }
  const unique = [...new Set(emails.map(e => e.toLowerCase()).filter(e => e.length <= 254 && EMAIL.test(e)))];
  return { name: text(job.username).slice(0, 100), emails: unique, plate };
}

async function signPageGeometry(row: SigningRow) {
  // Only a sign still to happen (or a stamp still to finish) needs the box drawn.
  if (row.status === 'unable' || (row.status === 'signed' && row.stampStatus === 'done')) return null;
  if (!row.signPage || row.boxX === null || row.boxY === null || row.boxW === null || row.boxH === null) return null;
  try {
    const page = (await getSigningPages(row.id))[row.signPage - 1];
    if (!page) return null;
    const quarter = page.rotate === 90 || page.rotate === 270;
    return {
      box: displayedBox(
        { x: Number(row.boxX), y: Number(row.boxY), w: Number(row.boxW), h: Number(row.boxH) },
        page.width, page.height, page.rotate,
      ),
      pageWidth: quarter ? page.height : page.width,
      pageHeight: quarter ? page.width : page.height,
    };
  } catch (error) {
    console.error('[agreement-signing] page geometry unavailable', row.id, error);
    return null;
  }
}

export async function mobileView(pool: Pool, row: SigningRow, canSign: boolean): Promise<MobileSigningView> {
  const [geometry, prefill] = await Promise.all([signPageGeometry(row), loadSigningPrefill(pool, row.jobId)]);
  const v = encodeURIComponent(row.id);
  return {
    ...mobileStatus(row),
    originalSha256: row.originalSha256.trim().toLowerCase(),
    pageCount: row.pageCount,
    signPage: row.signPage,
    box: geometry?.box ?? null,
    pageWidth: geometry?.pageWidth ?? null,
    pageHeight: geometry?.pageHeight ?? null,
    pageImageUrls: Array.from({ length: row.pageCount }, (_, i) => `${mobileBase(row.jobId)}/pages/${i + 1}?v=${v}`),
    prefill: { name: prefill.name, emails: prefill.emails },
    canSign: canSign && row.status === 'awaiting',
  };
}

/** The stamped copy's bytes, refused (null) if missing or no longer matching the hash taken at stamping. */
export async function readSignedCopy(row: SigningRow): Promise<Buffer | null> {
  if (row.status !== 'signed' || row.stampStatus !== 'done' || !row.signedUrl) return null;
  const bytes = await loadUploadBytes(row.signedUrl);
  if (!bytes) {
    console.error('[agreement-signing] signed copy could not be read', row.id);
    return null;
  }
  if (!row.signedSha256 || sha256Hex(bytes) !== row.signedSha256.trim().toLowerCase()) {
    console.error('[agreement-signing] signed copy no longer matches its hash', row.id);
    return null;
  }
  return bytes;
}
