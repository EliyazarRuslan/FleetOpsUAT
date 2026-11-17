/**
 * Publish a generated voucher PDF to the detailing job it was filled against,
 * so the Command Center attachment grid (fc_detailing_jobs.photo_urls) shows it
 * next to the job's photos. A voucher issues a PDF after each signed stage; the
 * job shows only its latest one.
 */
import { replaceDetailingJobPhotoUrl } from '@/server/detailingPhotos';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import { isIssuedPdfOf } from './pdfUrl';

/**
 * Add the voucher's current PDF to its job, dropping `previousPdfUrl` — but
 * only when that is an issued PDF of this same voucher; job photos and other
 * vouchers' PDFs are never removed.
 *
 * No-op when the voucher isn't tied to a job or has no PDF yet.
 * Never throws — a voucher that generated fine must not fail because the job
 * row vanished; the failure is logged for the server operator instead.
 */
export async function attachVoucherPdfToJob(
  form: VehicleVoucherForm,
  previousPdfUrl: string | null = null,
): Promise<void> {
  if (!form.jobId || !form.pdfUrl) return;
  const previous = previousPdfUrl !== form.pdfUrl && isIssuedPdfOf(form.id, previousPdfUrl) ? previousPdfUrl : null;

  try {
    const found = await replaceDetailingJobPhotoUrl(form.jobId, form.pdfUrl, previous);
    if (!found) {
      console.error(
        `[voucher-attach] job ${form.jobId} not found for voucher ${form.voucherNo}`,
      );
    }
  } catch (error) {
    console.error(
      `[voucher-attach] failed to attach ${form.voucherNo} to job ${form.jobId}:`,
      error,
    );
  }
}
