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
 * Add the voucher's current PDF to its job, dropping every other issued PDF of
 * this same voucher the job holds (a replayed or interleaved issue can have
 * left more than one); job photos and other vouchers' PDFs are never removed.
 *
 * No-op when the voucher isn't tied to a job or has no PDF yet.
 * Never throws — a voucher that generated fine must not fail because the job
 * row vanished; the failure is logged for the server operator instead.
 */
export async function attachVoucherPdfToJob(form: VehicleVoucherForm): Promise<void> {
  if (!form.jobId || !form.pdfUrl) return;
  const isThisVouchersPdf = (url: string): boolean => isIssuedPdfOf(form.id, url);

  try {
    const found = await replaceDetailingJobPhotoUrl(form.jobId, form.pdfUrl, isThisVouchersPdf);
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
