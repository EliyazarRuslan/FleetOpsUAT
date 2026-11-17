// What a new job-linked voucher can take from the job beyond the job card the
// phone already used: the customer on the vehicle's active agreement (the
// hirer, when the job names none) and the fleet's model. Only
// blank fields are filled; nothing the phone sent is replaced.
import { isAnswered } from '@/lib/vehicleVouchers/stages';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import type { PrefillKey, VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { plateKey } from '@/server/vehicleCondition/prefill';
import { loadAgreementCustomers, loadFleetInfo, loadPrefillJob } from '@/server/vehicleCondition/prefillQueries';

type Pool = Parameters<typeof loadPrefillJob>[0];

export interface JobFacts {
  hirerName: string | null;
  vehicleModel: string | null;
}

const FILLED: readonly PrefillKey[] = ['hirerName', 'vehicleModel'];

export function fillFromJobFacts(template: VoucherTemplate, formData: VoucherFormData, facts: JobFacts): VoucherFormData {
  const out: VoucherFormData = { ...formData };
  for (const section of template.sections) {
    // The job's facts are about the customer's vehicle, never the replacement.
    if (section.condition?.vehicle === 'REPLACEMENT') continue;
    for (const field of section.fields) {
      if (!field.prefill || !FILLED.includes(field.prefill)) continue;
      const value = facts[field.prefill as keyof JobFacts];
      const key = voucherFieldValueKey(section.key, field.key);
      if (value && !isAnswered(out[key])) out[key] = value;
    }
  }
  return out;
}

export async function loadJobFacts(pool: Pool, jobId: string): Promise<JobFacts | null> {
  const job = await loadPrefillJob(pool, jobId);
  const plate = plateKey(job?.vehicleNumber);
  if (!job || !plate) return null;
  const [customers, fleet] = await Promise.all([
    loadAgreementCustomers(pool, [plate]),
    loadFleetInfo(pool, [plate]),
  ]);
  return {
    hirerName: customers.get(plate) ?? null,
    vehicleModel: job.vehicleModel ?? fleet.get(plate)?.model ?? null,
  };
}

/** The create route's step: never blocks a voucher — a failed lookup leaves the form as sent. */
export async function withJobFacts(
  pool: Pool, template: VoucherTemplate, jobId: string, formData: VoucherFormData,
): Promise<VoucherFormData> {
  try {
    const facts = await loadJobFacts(pool, jobId);
    return facts ? fillFromJobFacts(template, formData, facts) : formData;
  } catch (error) {
    console.error('[vouchers] job facts lookup failed', { jobId }, error);
    return formData;
  }
}
