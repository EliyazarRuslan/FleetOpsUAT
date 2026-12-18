/**
 * Step 2–4 of the sign write order: stamp the signed row's original, store
 * the signed copy beside it, record it, and attach it to the job. No database
 * lock is held while pdf-lib or storage run; setStampResult takes its own.
 */
import { createHash } from 'node:crypto';
import type { sql } from '@/lib/db';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';
import { attachToJob, fileStem, jobPlate, storeJobPdf } from './jobFiles';
import { readVerifiedOriginal } from './pageImages';
import { stampAgreement, type StampInput } from './stamp';
import { getById, setStampResult } from './store';
import type { SigningRow } from './types';

type Pool = sql.ConnectionPool;
const inflight = new Map<string, Promise<{ ok: boolean }>>();

function stampable(row: SigningRow): boolean {
  return row.status === 'signed' && (row.stampStatus === 'pending' || row.stampStatus === 'failed');
}

function stampInput(row: SigningRow, original: Uint8Array, signaturePng: Uint8Array, plate: string | null): StampInput {
  const { boxX, boxY, boxW, boxH, signPage } = row;
  if (signPage === null || boxX === null || boxY === null || boxW === null || boxH === null) {
    throw new Error(`Signing ${row.id} has no confirmed placement`);
  }
  if (!row.signatureSha256 || !row.receivedAt) throw new Error(`Signing ${row.id} is missing its signature record`);
  return {
    original, signaturePng, signPage,
    box: { x: Number(boxX), y: Number(boxY), w: Number(boxW), h: Number(boxH) },
    signer: {
      name: row.signerName ?? '',
      designation: row.signerDesignation ?? '',
      nric: row.signerNoNric ? { noNric: true, idNote: row.signerIdNote ?? '' } : { last4: row.signerNricLast4 ?? '' },
    },
    witnessName: row.witnessName ?? '',
    signedAt: row.signedAtDevice ?? row.receivedAt,
    receivedAt: row.receivedAt,
    record: {
      jobId: row.jobId, plate: plate ?? '-', filename: row.originalFilename,
      originalSha256: row.originalSha256, signatureSha256: row.signatureSha256,
    },
  };
}

async function stampAndStore(pool: Pool, row: SigningRow) {
  if (!row.signatureUrl) throw new Error(`Signing ${row.id} has no signature image`);
  const [original, signature, plate] = await Promise.all([
    readVerifiedOriginal(row), loadUploadBytes(row.signatureUrl), jobPlate(pool, row.jobId),
  ]);
  if (!signature) throw new Error(`Signature image for signing ${row.id} could not be read`);
  // stampAgreement refuses when either hash no longer matches, before anything is stored.
  const stamped = await stampAgreement(stampInput(row, original, new Uint8Array(signature), plate));
  const stored = await storeJobPdf({
    jobId: row.jobId, plate, bytes: stamped,
    storedName: `${fileStem(row.originalFilename)}-signed.pdf`,
    caption: `Detailing job ${row.jobId} signed agreement`, uploadedByUserId: null,
  });
  await setStampResult(pool, row.id, {
    ok: true, signedPhotoId: stored.photoId, signedUrl: stored.url,
    signedSha256: createHash('sha256').update(stamped).digest('hex'),
  });
  // The row is done at this point; a failed merge must not flip it back to failed (a retry would stamp twice).
  try {
    await attachToJob(row.jobId, stored.url);
  } catch (error) {
    console.error('[agreement-signing] signed copy stored but not attached to the job', row.id, error);
  }
}

async function markFailed(pool: Pool, signingId: string) {
  try {
    await setStampResult(pool, signingId, { ok: false });
  } catch (error) {
    console.error('[agreement-signing] could not record stamp failure', signingId, error);
  }
}

/** One stamp per signing per process: a concurrent caller (GET retry, phone sign, Retry button) shares its result. */
export function finishStamp(pool: Pool, signingId: string): Promise<{ ok: boolean }> {
  const pending = inflight.get(signingId);
  if (pending) return pending;
  const work = runStamp(pool, signingId).finally(() => inflight.delete(signingId));
  inflight.set(signingId, work);
  return work;
}

async function runStamp(pool: Pool, signingId: string): Promise<{ ok: boolean }> {
  try {
    const row = await getById(pool, signingId);
    if (!row || !stampable(row)) {
      console.error('[agreement-signing] signing is not waiting for a stamp', signingId, row?.status, row?.stampStatus);
      return { ok: false };
    }
    await stampAndStore(pool, row);
    return { ok: true };
  } catch (error) {
    console.error('[agreement-signing] stamping failed', signingId, error);
    await markFailed(pool, signingId);
    return { ok: false };
  }
}
