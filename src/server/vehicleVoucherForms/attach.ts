/**
 * Publish a generated voucher PDF to the detailing job it was filled against,
 * so the Command Center attachment grid (fc_detailing_jobs.photo_urls) shows it
 * next to the job's photos.
 */
import { mergeDetailingJobPhotoUrls } from '@/server/detailingPhotos';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';

/**
 * No-op when the voucher isn't tied to a job or has no PDF yet.
 * Never throws — a voucher that generated fine must not fail because the job
 * row vanished; the failure is logged for the server operator instead.
 */
export async function attachVoucherPdfToJob(form: VehicleVoucherForm): Promise<void> {
  if (!form.jobId || !form.pdfUrl) return;

  try {
    const merged = await mergeDetailingJobPhotoUrls(form.jobId, [form.pdfUrl]);
    if (!merged) {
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
