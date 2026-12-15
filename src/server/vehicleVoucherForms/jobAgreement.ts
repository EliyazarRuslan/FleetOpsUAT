import { getReadPool, sql } from '@/lib/db';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import { isAnswered } from '@/lib/vehicleVouchers/stages';
import type { VehicleVoucherForm, VoucherFormData } from '@/lib/vehicleVouchers/types';
import { agreementColumnsReady } from '@/server/detailing/agreementColumns';
import { inConditionTransaction, txExec, type Exec } from '@/server/vehicleCondition/txn';
import { lockVoucherRow, writeDraftData } from './voucherData';
import { findTemplate, mapRow } from './voucherRows';

function agreementField(form: VehicleVoucherForm) {
  for (const section of findTemplate(form.voucherType)?.sections ?? []) {
    if (section.signatures.length || section.condition?.vehicle === 'REPLACEMENT') continue;
    const field = section.fields.find(f => f.prefill === 'agreementNo');
    if (field) return { section: section.key, key: voucherFieldValueKey(section.key, field.key) };
  }
  return null;
}

function editableAgreement(form: VehicleVoucherForm, field = agreementField(form)) {
  if (!field || form.status !== 'DRAFT' || form.signatures.length || !form.jobId) return null;
  return Object.hasOwn(form.sectionLocks ?? {}, field.section) ? null : field.key;
}

// Read on the transaction connection after locking the voucher. Never look up a job by plate.
async function sameCarJob(exec: Exec, form: VehicleVoucherForm) {
  const plate = normalizeVehiclePlate(form.vehicleNumber ?? '');
  if (!plate || !await agreementColumnsReady()) return null;
  const { recordset: [job] } = await exec().input('jobId', sql.NVarChar(100), form.jobId)
    .query<{ vehicle_number: string | null; agreement_no: string | null }>(
      'SELECT vehicle_number, agreement_no FROM fc_detailing_jobs WHERE id = @jobId',
    );
  return job && normalizeVehiclePlate(job.vehicle_number ?? '') === plate ? job : null;
}

// The display mapper drops incomplete signatures. Only an empty list is safe.
function hasStoredSignature(raw: string | null) {
  const value = raw?.trim();
  return !!value && !/^\[\s*\]$/.test(value);
}

/** A whole-form save from an already open editor may still have an empty agreement. */
export async function fillBlankAgreement(
  exec: Exec, form: VehicleVoucherForm, data: VoucherFormData, rawSignatures: string | null = null,
) {
  const field = agreementField(form);
  // A first signature can precede the section lock on a multi-signer form.
  if (field && (form.signatures.length || hasStoredSignature(rawSignatures))) {
    const { [field.key]: incoming, ...rest } = data;
    const stored = form.formData[field.key];
    if (stored === incoming) return data;
    return stored === undefined ? rest : { ...rest, [field.key]: stored };
  }
  const key = editableAgreement(form, field);
  if (!key || isAnswered(data[key])) return data;
  const job = await sameCarJob(exec, form);
  return job?.agreement_no ? { ...data, [key]: job.agreement_no } : data;
}

async function propagateOne(id: number, jobId: string, oldNo: string | null, newNo: string | null) {
  await inConditionTransaction(async tx => {
    const exec = txExec(tx);
    const row = await lockVoucherRow(exec, id);
    if (!row || row.job_id !== jobId || row.status !== 'DRAFT') return;
    if (hasStoredSignature(row.signatures)) return;
    const form = mapRow(row);
    const key = editableAgreement(form);
    if (!key) return;
    const current = form.formData[key];
    if (isAnswered(current) && current !== oldNo) return;
    if (current === newNo || (!isAnswered(current) && !newNo)) return;
    const job = await sameCarJob(exec, form);
    if (!job || job.agreement_no !== newNo) return;
    await writeDraftData(exec, id, { ...form.formData, [key]: newNo ?? '' });
  }, 'voucher-agreement');
}

export async function propagateAgreementToDraftVouchers(jobId: string, oldNo: string | null, newNo: string | null) {
  if (oldNo === newNo || !await agreementColumnsReady()) return;
  const pool = await getReadPool();
  const { recordset } = await pool.request().input('jobId', sql.NVarChar(100), jobId)
    .query<{ id: number }>("SELECT id FROM fc_vehicle_voucher_forms WHERE job_id = @jobId AND status = 'DRAFT'");
  await Promise.all(recordset.map(async ({ id }) => {
    try {
      await propagateOne(id, jobId, oldNo, newNo);
    } catch (error) {
      console.error('[agreement] draft voucher update failed:', id, error instanceof Error ? error.message : String(error));
    }
  }));
}
