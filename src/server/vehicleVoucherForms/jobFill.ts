// What a new job-linked voucher can take from the job beyond the job card the
// phone already used: the customer on the vehicle's active agreement (the
// hirer, when the job names none) and the fleet's model. Only
// blank fields are filled; nothing the phone sent is replaced.
//
// A voucher about another car than the job's (the Close of an Open-Close
// trip: the job names the car going out, the Close the car coming back) takes
// that car's facts — never the job car's model (rental voucher split, C1).
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { isAnswered } from '@/lib/vehicleVouchers/stages';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import type { PrefillKey, VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { plateKey } from '@/server/vehicleCondition/prefill';
import { loadAgreementCustomers, loadFleetInfo, loadPrefillJob } from '@/server/vehicleCondition/prefillQueries';

type Pool = Parameters<typeof loadPrefillJob>[0];

export interface JobFacts {
  agreementNo: string | null;
  hirerName: string | null;
  vehicleModel: string | null;
}

const FILLED: readonly PrefillKey[] = ['hirerName', 'vehicleModel', 'agreementNo'];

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

/**
 * Facts about the voucher's car: the job's vehicle, or — when `voucherPlate`
 * names another car — that car (its agreement and fleet model only; the job's
 * model snapshot describes the job's car).
 */
export async function loadJobFacts(pool: Pool, jobId: string, voucherPlate?: string | null): Promise<JobFacts | null> {
  const job = await loadPrefillJob(pool, jobId);
  const jobPlate = plateKey(job?.vehicleNumber);
  const own = normalizeVehiclePlate(voucherPlate ?? '');
  const otherCar = own !== '' && own !== normalizeVehiclePlate(jobPlate);
  const plate = otherCar ? own : jobPlate;
  if (!job || !plate) return null;
  const [customers, fleet] = await Promise.all([
    loadAgreementCustomers(pool, [plate]),
    loadFleetInfo(pool, [plate]),
  ]);
  return {
    agreementNo: otherCar ? null : job.agreementNo,
    hirerName: customers.get(plate) ?? null,
    vehicleModel: (otherCar ? null : job.vehicleModel) ?? fleet.get(plate)?.model ?? null,
  };
}

/**
 * The create route's step: never blocks a voucher — a failed lookup leaves the
 * form as sent. `voucherPlate`: the plate the voucher is created with.
 */
export async function withJobFacts(
  pool: Pool, template: VoucherTemplate, jobId: string, formData: VoucherFormData, voucherPlate?: string | null,
): Promise<VoucherFormData> {
  try {
    const facts = await loadJobFacts(pool, jobId, voucherPlate);
    return facts ? fillFromJobFacts(template, formData, facts) : formData;
  } catch (error) {
    console.error('[vouchers] job facts lookup failed', { jobId }, error);
    return formData;
  }
}
