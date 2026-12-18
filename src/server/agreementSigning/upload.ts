import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { sql } from '@/lib/db';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import {
  isCloseRentalScopePair, isOpenCloseRentalScopePair, isOpenRentalDetailingJob, isOpenRentalScopePair,
} from '@/lib/openRental';
import { inspectPdf } from './scan';
import { agreementSigningReady } from './schema';
import { createPlacing, getActiveForJob, getHistoryForJob } from './store';
import { SigningError, type SigningRow } from './types';

type Pool = sql.ConnectionPool;
type Upload = {
  jobId: string; photoId: string; url: string; bytes: Uint8Array; filename: string; actor: string;
};
type Failure = { error: { code: string; message: string } };
type Preflight = { jobId: string; warning?: 'LEG_ALREADY_DELIVERED' } | Failure;
type Job = {
  job_type: string | null; job_scope: string | null; time_slot: string | null;
  workshop_scopes: string | null; status: string | null;
};

export const MAX_SIGNING_BYTES = 9 * 1024 * 1024;
const failed = (code: string, message: string): Failure => ({ error: { code, message } });
const conflict = () => failed('AGREEMENT_SIGN_ACTIVE_EXISTS', 'This job already has an active signing.');

export function signingFailure(error: unknown): Failure {
  console.error('[agreement-signing] could not start signing', error);
  if (error instanceof SigningError && error.code === 'AGREEMENT_SIGN_ACTIVE_EXISTS') return conflict();
  return failed('AGREEMENT_SIGN_FAILED', 'Could not start signing. The file is still attached.');
}

// Only one document can be active. Invalid indexes never select a different attachment.
function signingFileIndex(raw: FormDataEntryValue, files: readonly File[]): number | Failure | null {
  const invalid = () => failed('AGREEMENT_SIGN_INVALID_FLAGS', 'Select one PDF for customer signature.');
  if (typeof raw !== 'string') return invalid();
  try {
    const parsed = z.array(z.number().int().nonnegative()).max(1).safeParse(JSON.parse(raw));
    if (!parsed.success) return invalid();
    const [index] = parsed.data;
    if (index === undefined) return null;
    return files[index]?.type.toLowerCase() === 'application/pdf' ? index : invalid();
  } catch (error) {
    console.error('[agreement-signing] invalid signFlags', error);
    return invalid();
  }
}

async function jobState(pool: Pool, jobId: string) {
  const result = await pool.request().input('jobId', jobId).query<Job>(
    `SELECT job_type, job_scope, time_slot, workshop_scopes, status
     FROM fc_detailing_jobs WHERE id = @jobId`,
  );
  const job = result.recordset[0];
  const pairs = normalizeWorkshopScopes(job?.workshop_scopes);
  const legs = pairs.filter(p => isOpenCloseRentalScopePair(p) || isOpenRentalScopePair(p));
  const label = { scope: job?.job_scope, workshop: job?.job_type };
  // The shared planner helper also covers collection-only jobs for replacement sync.
  const collectionOnly = job?.time_slot?.trim().toUpperCase() === 'CLOSE_RENTAL'
    || isCloseRentalScopePair(label) || pairs.some(isCloseRentalScopePair);
  const eligible = legs.length > 0 || isOpenCloseRentalScopePair(label) || isOpenRentalScopePair(label)
    || (job && !collectionOnly
      && isOpenRentalDetailingJob({ jobType: job.job_type, jobScope: job.job_scope, timeSlot: job.time_slot }));
  const live = legs.filter(p => !p.unsuccessful);
  const isDelivered = (p: (typeof legs)[number]) => String(p.deliveredAt ?? '').trim() !== '';
  return {
    eligible,
    // Warn only when every live handover is already delivered; an open undelivered one still waits.
    delivered: live.some(isDelivered) && !live.some(p => !isDelivered(p) && !p.completed),
    // Delivered still allows a late signature until Submit Job closes the visit.
    noOpenVisit: !legs.some(p => !p.completed && !p.unsuccessful),
    jobFailed: job?.status?.trim().toUpperCase() === 'FAILED',
  };
}

const notOpenRental = () =>
  failed('AGREEMENT_SIGN_NOT_OPEN_RENTAL', 'Only Open Rental or Open-Close jobs can request a signature.');

/** Job-type check shared by upload and replace. */
export async function checkJobEligible(pool: Pool, jobId: string): Promise<Failure | null> {
  return (await jobState(pool, jobId)).eligible ? null : notOpenRental();
}

/** Size and scanned-only checks shared by upload and replace. */
export async function validateSigningPdf(
  bytes: Uint8Array,
): Promise<{ pageCount: number; sha256: string } | Failure> {
  if (bytes.byteLength > MAX_SIGNING_BYTES) return failed('AGREEMENT_SIGN_TOO_LARGE', 'PDFs over 9 MB cannot be signed.');
  const pdf = await inspectPdf(bytes);
  if (!pdf.ok) return failed(`AGREEMENT_SIGN_${pdf.code}`, pdf.message);
  if (!pdf.scanned) return failed('AGREEMENT_SIGN_NOT_SCANNED', 'Only scanned PDFs can be signed on the phone for now.');
  return { pageCount: pdf.pageCount, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** Run before storage. A conflict prevents signing but never drops the ordinary attachment. */
async function checkSigningUpload(pool: Pool, jobId: string): Promise<Preflight> {
  try {
    const job = await jobState(pool, jobId);
    if (!job.eligible) return notOpenRental();
    if (await getActiveForJob(pool, jobId)) return conflict();
    return job.delivered ? { jobId, warning: 'LEG_ALREADY_DELIVERED' } : { jobId };
  } catch (error) {
    return signingFailure(error);
  }
}

export async function prepareSigning(
  pool: Pool, id: string, flags: FormDataEntryValue | null, files: readonly File[],
) {
  if (flags === null) return null;
  try {
    if (!(await agreementSigningReady(pool))) return null;
    const index = signingFileIndex(flags, files);
    if (typeof index !== 'number') return index;
    const check = await checkSigningUpload(pool, id);
    return 'error' in check ? check : { index, check };
  } catch (error) {
    return signingFailure(error);
  }
}

/** Reuse the route's pre-storage check. The unique index arbitrates concurrent uploads. */
export async function startSigningForUpload(
  pool: Pool, upload: Upload, checked?: Preflight,
): Promise<{ id: string } | Failure> {
  const check = checked ?? await checkSigningUpload(pool, upload.jobId);
  if ('error' in check) return check;
  if (check.jobId !== upload.jobId) return failed('AGREEMENT_SIGN_BAD_STATE', 'The job changed during upload.');
  try {
    const pdf = await validateSigningPdf(upload.bytes);
    if ('error' in pdf) return pdf;
    const row = await createPlacing(pool, {
      jobId: upload.jobId, originalPhotoId: upload.photoId, originalUrl: upload.url,
      originalSha256: pdf.sha256, filename: upload.filename.slice(0, 255), pageCount: pdf.pageCount,
      createdBy: upload.actor,
    });
    return { id: row.id };
  } catch (error) {
    return signingFailure(error);
  }
}

async function signingsForJob(pool: Pool, jobId: string): Promise<SigningRow[]> {
  const [active, history] = await Promise.all([getActiveForJob(pool, jobId), getHistoryForJob(pool, jobId)]);
  return active ? [active, ...history] : history;
}

export async function isSigningLinked(pool: Pool, jobId: string, url: string) {
  const rows = await signingsForJob(pool, jobId);
  return rows.some(row => row.status !== 'voided'
    && (row.originalUrl === url || row.signedUrl === url || row.signatureUrl === url));
}

export async function signingTilesForJob(pool: Pool, jobId: string) {
  const rows = await signingsForJob(pool, jobId);
  if (!rows.length) return [];
  const { noOpenVisit, jobFailed } = await jobState(pool, jobId);
  return rows.flatMap(row => {
    const tile = {
      signingId: row.id, status: row.status, stampStatus: row.stampStatus, signerName: row.signerName,
      unableReason: row.unableReason, noOpenVisit, jobFailed,
    };
    return [
      { ...tile, photoId: row.originalPhotoId, role: 'original' as const },
      ...(row.signedPhotoId ? [{ ...tile, photoId: row.signedPhotoId, role: 'signed' as const }] : []),
    ];
  });
}
