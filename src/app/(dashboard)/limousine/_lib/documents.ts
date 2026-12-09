import { MASTER_RATE_DOCUMENT_MAX_BYTES, MASTER_RATE_DOCUMENT_TYPES } from '@/lib/limousineAccountRates';
import { fetchCheckedJson, type ApiEnvelope } from './limoFetch';

export const jobDocumentsUrl = (jobId: string) => `/api/bookings/${encodeURIComponent(jobId)}/documents`;

export const masterRateDocumentsUrl = (accountId: string, periodId: string) =>
  `/api/limousine/accounts/${encodeURIComponent(accountId)}/master-rates/${encodeURIComponent(periodId)}/documents`;

/** Client-side check mirroring the server's, so a bad pick fails before upload. */
export function masterRateDocumentError(file: File): string | null {
  if (!MASTER_RATE_DOCUMENT_TYPES[file.type]) return `${file.name}: use PDF, image, Word or Excel.`;
  if (file.size === 0) return `${file.name}: file is empty.`;
  if (file.size > MASTER_RATE_DOCUMENT_MAX_BYTES) return `${file.name}: larger than 15MB.`;
  return null;
}

/** A document call whose envelope must say `success: true`. */
export async function documentRequest<T extends ApiEnvelope>(url: string, fallback: string, init?: RequestInit): Promise<T> {
  const result = await fetchCheckedJson<T>(url, fallback, init);
  if (result.success !== true) throw new Error(result.error ?? fallback);
  return result;
}

async function uploadTo(url: string, file: File) {
  const body = new FormData();
  body.append('file', file);
  await documentRequest(url, `Could not upload ${file.name}`, { method: 'POST', body });
}

/** Run `step` for each item one after another, in order; the first failure stops the rest. */
export async function inSequence<T>(items: readonly T[], step: (item: T) => Promise<unknown>): Promise<void> {
  await items.reduce<Promise<unknown>>((previous, item) => previous.then(() => step(item)), Promise.resolve());
}

/** Upload one file to a saved job. */
export const uploadJobDocument = (jobId: string, file: File) => uploadTo(jobDocumentsUrl(jobId), file);

export const uploadMasterRateDocument = (accountId: string, periodId: string, file: File) =>
  uploadTo(masterRateDocumentsUrl(accountId, periodId), file);

/**
 * Upload each file in pick order, carrying on past a failure (the record already
 * exists, so one bad file must not block the rest). Failures are logged under
 * `logLabel`; returns the names that did not attach.
 */
export async function uploadEachKeepingFailures(
  files: readonly File[],
  upload: (file: File) => Promise<void>,
  logLabel: string,
): Promise<string[]> {
  const failed: string[] = [];
  await inSequence(files, (file) => upload(file).catch((error: unknown) => {
    console.error(logLabel, error);
    failed.push(file.name);
  }));
  return failed;
}
