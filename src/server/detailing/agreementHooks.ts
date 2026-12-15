import { propagateAgreementToDraftVouchers } from '@/server/vehicleVoucherForms/jobAgreement';
import { pushJobUpdated } from '@/server/events';

/** Single extension point for voucher propagation after a persisted number change. */
export async function onJobAgreementChanged(jobId: string, oldNo: string | null, newNo: string | null): Promise<void> {
  if (oldNo === newNo) return;
  try { pushJobUpdated({ id: jobId }); }
  catch (error) { console.error('[agreement] job update notification failed:', error instanceof Error ? error.message : String(error)); }
  try { await propagateAgreementToDraftVouchers(jobId, oldNo, newNo); }
  catch (error) { console.error('[agreement] voucher propagation failed:', error instanceof Error ? error.message : String(error)); }
}
