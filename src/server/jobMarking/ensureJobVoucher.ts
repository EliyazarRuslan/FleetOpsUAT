/**
 * Job marking — find a detailing job's voucher, or create its DRAFT once.
 *
 * Creating is serialised per job with an application lock held by a
 * transaction (it only carries the lock; the read and the insert run on the
 * pool), so two phones tapping at once end up with one voucher.
 */
import { getLockPool, getPool, getReadPool, sql } from '@/lib/db';
import { formKindOf, voucherTypesOf, type JobFormKind, type JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import { isTwoSectionRentalType, rentalLegOf, type RentalLeg } from '@/lib/vehicleVouchers/rentalLegs';
import { voucherNoFromId, type VehicleVoucherForm, type VoucherFormData, type VoucherTypeId } from '@/lib/vehicleVouchers/types';
import { logAudit } from '@/server/audit';
import { isBusy } from '@/server/vehicleCondition/txn';
import { isCloseLegType, prepareCloseCreation } from '@/server/rentalVouchers/closeCreation';
import type { OpenLink } from '@/server/rentalVouchers/openLink';
import { withJobFacts } from '@/server/vehicleVoucherForms/jobFill';
import { createVoucherForm, findTemplate, voidUnsignedDraft } from '@/server/vehicleVoucherForms/store';
import { mapRow, SELECT_COLUMNS, type VoucherRow } from '@/server/vehicleVoucherForms/voucherRows';

const LOCK_TIMEOUT_MS = 5000;

export interface EnsureJobVoucherInput {
  jobId: string;
  voucherType: VoucherTypeId;
  vehicleNumber: string | null;
  company: string | null;
  /** Used only when a voucher is created. */
  formData: VoucherFormData;
  createdBy: { id: string; name: string | null };
}

/** The per-job lock could not be taken in time. */
export class JobVoucherBusyError extends Error {
  constructor() {
    super('Another phone is opening this job’s voucher; retry');
    this.name = 'JobVoucherBusyError';
  }
}

async function newestLive(jobId: string, types: readonly string[]): Promise<JobVoucherRef | null> {
  if (types.length === 0) return null;
  const pool = await getReadPool();
  // The ids are registry constants, each bound as its own parameter.
  const request = types.reduce(
    (req, type, i) => req.input(`type${i}`, sql.NVarChar(40), type),
    pool.request().input('jobId', sql.NVarChar(100), jobId),
  );
  const result = await request
    .query<VoucherRow>(`SELECT TOP 1 id, voucher_type, status FROM fc_vehicle_voucher_forms
      WHERE job_id = @jobId AND status IN ('DRAFT', 'SIGNED')
        AND voucher_type IN (${types.map((_, i) => `@type${i}`).join(', ')})
      ORDER BY CASE WHEN status = 'DRAFT' THEN 0 ELSE 1 END, id DESC`);
  const row = result.recordset[0];
  if (!row) return null;
  return { id: row.id, voucherNo: voucherNoFromId(row.id), voucherType: row.voucher_type, status: row.status };
}

/**
 * The job's newest usable voucher of one kind of form (exchange or rental):
 * DRAFT first, else the newest SIGNED. VOID is never returned, nor a voucher
 * on any other form — a pre-open check, the other kind, a retired form.
 *
 * A rental asked for one leg gets that leg's own voucher; failing that, a live
 * two-section (old) voucher on the job, which serves both legs.
 */
export async function findJobVoucher(jobId: string, kind: JobFormKind, leg?: RentalLeg): Promise<JobVoucherRef | null> {
  const types = voucherTypesOf(kind);
  if (kind !== 'rental' || !leg) return newestLive(jobId, types);
  const own = await newestLive(jobId, types.filter((type) => rentalLegOf(type) === leg));
  return own ?? newestLive(jobId, types.filter(isTwoSectionRentalType));
}

async function takeJobLock(tx: sql.Transaction, jobId: string): Promise<void> {
  let result: number | undefined;
  try {
    const lock = await new sql.Request(tx)
      .input('resource', sql.NVarChar(255), `job-voucher:${jobId}`)
      .query<{ result: number }>(`DECLARE @result int;
        EXEC @result=sys.sp_getapplock @Resource=@resource,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=${LOCK_TIMEOUT_MS};
        SELECT @result result;`);
    result = lock.recordset[0]?.result;
  } catch (error) {
    if (isBusy(error)) throw new JobVoucherBusyError();
    throw error;
  }
  if (result === undefined || result < 0) throw new JobVoucherBusyError();
}

async function findDraft(jobId: string, voucherType: string): Promise<VehicleVoucherForm | null> {
  const pool = await getPool();
  const result = await pool.request()
    .input('jobId', sql.NVarChar(100), jobId)
    .input('type', sql.NVarChar(40), voucherType)
    .query<VoucherRow>(`SELECT TOP 1 ${SELECT_COLUMNS} FROM fc_vehicle_voucher_forms
      WHERE job_id = @jobId AND voucher_type = @type AND status = 'DRAFT'
      ORDER BY id DESC`);
  const row = result.recordset[0];
  return row ? mapRow(row) : null;
}

async function createWithFacts(input: EnsureJobVoucherInput): Promise<VehicleVoucherForm> {
  const template = findTemplate(input.voucherType);
  if (!template) throw new Error(`Unknown voucher type: ${input.voucherType}`);
  const formData = await withJobFacts(await getReadPool(), template, input.jobId, input.formData, input.vehicleNumber);
  return createVoucherForm({
    voucherType: input.voucherType,
    jobId: input.jobId,
    vehicleNumber: input.vehicleNumber,
    company: input.company,
    formData,
    createdBy: input.createdBy,
  });
}

/**
 * Guard transaction on the lock pool (its own small pool). Any failure to get
 * or begin it is "busy" (as withLockGuard does): a full pool rejects with tarn's
 * TimeoutError, which isBusy cannot recognise. The cause is logged.
 */
async function beginGuard(jobId: string): Promise<sql.Transaction> {
  try {
    const tx = new sql.Transaction(await getLockPool());
    await tx.begin();
    return tx;
  } catch (error) {
    console.error('[job-marking] lock pool unavailable', { jobId }, error);
    throw new JobVoucherBusyError();
  }
}

/**
 * A recovery job takes either the exchange form or the Service Breakdown Form,
 * by the SRT's vehicle outcome — never both. Opening one switches away from
 * the other.
 */
const SWITCH_PARTNER: Partial<Record<JobFormKind, JobFormKind>> = { exchange: 'breakdown', breakdown: 'exchange' };

/** How the phone names a signed form that blocks the switch. */
const KIND_TITLE: Record<JobFormKind, string> = {
  exchange: 'Vehicle Exchange Form',
  breakdown: 'Service Breakdown Form',
  rental: 'Rental Voucher',
};

/**
 * The other form already holds work — signed (fully or in part), or damage
 * marked — so the job keeps it and this one is not created.
 */
export interface JobVoucherConflict {
  conflict: { signedKind: JobFormKind; title: string; reason: 'signed' | 'marked' };
}

/** A Close refused: the car's Open voucher is not signed yet. */
export interface OpenVoucherUnsigned {
  openUnsigned: { voucherNo: string };
}

/** `link` is set when a Close voucher was just created — what it follows. */
export type EnsureJobVoucherResult =
  | { voucher: VehicleVoucherForm; created: boolean; link?: OpenLink }
  | JobVoucherConflict
  | OpenVoucherUnsigned;

type PartnerRow = { id: number; status: string; signatures: string | null; has_work?: number | boolean | null };

function hasSignatures(text: string | null): boolean {
  if (!text) return false;
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return true; // unreadable — treat as signed, never void it
  }
}

/** The job's live (DRAFT / SIGNED) vouchers of one kind, raw signatures kept for the void guard. */
async function findLiveOfKind(jobId: string, kind: JobFormKind): Promise<PartnerRow[]> {
  const pool = await getPool();
  const types = voucherTypesOf(kind);
  const request = types.reduce(
    (req, type, i) => req.input(`type${i}`, sql.NVarChar(40), type),
    pool.request().input('jobId', sql.NVarChar(100), jobId),
  );
  // has_work: damage marking started on it (a condition row exists) — never voided.
  const result = await request.query<PartnerRow>(`SELECT f.id, f.status, f.signatures,
      CASE WHEN EXISTS (SELECT 1 FROM fc_vehicle_conditions c WHERE c.voucher_id = f.id) THEN 1 ELSE 0 END AS has_work
    FROM fc_vehicle_voucher_forms f
    WHERE f.job_id = @jobId AND f.status IN ('DRAFT', 'SIGNED')
      AND f.voucher_type IN (${types.map((_, i) => `@type${i}`).join(', ')})`);
  return result.recordset;
}

/**
 * Switching forms: a signed partner form blocks it (the conflict); unsigned
 * partner drafts are voided so the job never holds two live forms.
 */
async function switchAwayFromPartner(input: EnsureJobVoucherInput): Promise<JobVoucherConflict | null> {
  const kind = formKindOf(input.voucherType);
  const partner = kind ? SWITCH_PARTNER[kind] : undefined;
  if (!kind || !partner) return null;
  const live = await findLiveOfKind(input.jobId, partner);
  const conflictOf = (reason: 'signed' | 'marked'): JobVoucherConflict => ({
    conflict: { signedKind: partner, title: KIND_TITLE[partner], reason },
  });
  if (live.some((v) => v.status === 'SIGNED' || hasSignatures(v.signatures))) return conflictOf('signed');
  if (live.some((v) => Boolean(v.has_work))) return conflictOf('marked');
  // One at a time: a draft signed meanwhile makes its void find no row — that is a conflict too.
  for (const draft of live) {
    if (!(await voidUnsignedDraft(draft.id, draft.signatures))) return conflictOf('signed');
    void logAudit({
      userId: 0,
      userEmail: `mobile:${input.createdBy.id}`,
      userName: input.createdBy.name ?? '',
      action: 'UPDATE',
      module: 'vehicle-vouchers',
      recordTable: 'fc_vehicle_voucher_forms',
      recordId: String(draft.id),
      fieldName: 'VOUCHER_VOIDED',
      newValue: `Switched to ${KIND_TITLE[kind]}`,
    });
  }
  return null;
}

/** Creates the voucher; a Close first checks the car's Open (unsigned refuses) and follows it. */
async function createNew(input: EnsureJobVoucherInput): Promise<EnsureJobVoucherResult> {
  if (!isCloseLegType(input.voucherType)) return { voucher: await createWithFacts(input), created: true };
  const prep = await prepareCloseCreation(input.vehicleNumber ?? '', input.formData);
  if (!prep.ok) return { openUnsigned: { voucherNo: prep.voucherNo } };
  const voucher = await createWithFacts({ ...input, formData: prep.formData });
  return { voucher, created: true, link: prep.link };
}

/**
 * Returns the job's DRAFT voucher of this form, creating it if there is none;
 * or the conflict when the job's other recovery form is already signed.
 */
export async function ensureJobVoucher(input: EnsureJobVoucherInput): Promise<EnsureJobVoucherResult> {
  const tx = await beginGuard(input.jobId);
  try {
    await takeJobLock(tx, input.jobId);
    const conflict = await switchAwayFromPartner(input);
    if (conflict) {
      await tx.commit();
      return conflict;
    }
    const existing = await findDraft(input.jobId, input.voucherType);
    // The Open link is read inside the job lock, so two phones closing at once see the same Open.
    const outcome: EnsureJobVoucherResult = existing ? { voucher: existing, created: false } : await createNew(input);
    await tx.commit();
    return outcome;
  } catch (error) {
    try {
      await tx.rollback();
    } catch (rollbackError) {
      console.error('[job-voucher] rollback failed', rollbackError);
    }
    throw error;
  }
}
