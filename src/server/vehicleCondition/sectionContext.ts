// Per-section vehicle context of a caller's voucher (spec 2026-10-21 §6.1),
// shared by the prefill GET and the condition PUT so both agree on which
// vehicle / diagram / agreement a section is about. The PUT takes its context
// ONLY from here — never from the request body.
//
// Job-derived data (job plate, replacement plate, agreement, readings) is used
// only while the caller is still on the voucher's job (callerJobAccess OK);
// otherwise the voucher is treated as manual: its own plate, no agreement.
import type { MobileUser } from '@/lib/mobile/types';
import type { DiagramType } from '@/lib/vehicleCondition/types';
import type { VehicleVoucherForm, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { callerJobAccess } from '@/server/mobile/jobAssignment';
import { listLatestReadings } from '@/server/vehicleReadings/latest';
import { buildPrefill, platesFor, typedPlatesFor, type SectionPrefill } from './prefill';
import { loadAgreements, loadFleetInfo, loadPrefillJob, loadSignedStagePlates } from './prefillQueries';
import { backToBackHandOverVoucherId } from '@/server/backToBack/handOver';

type Pool = Parameters<typeof loadPrefillJob>[0] & Parameters<typeof callerJobAccess>[0];
type VoucherRef = Pick<VehicleVoucherForm, 'jobId' | 'vehicleNumber'> & Partial<Pick<VehicleVoucherForm, 'id' | 'formData'>>;

export interface VoucherPrefillOptions {
  /** Visit (pair seq) for the readings lookup; null = latest. */
  visitSeq?: number | null;
  /** Skip the readings query (the PUT does not need it). */
  withReadings?: boolean;
}

export interface VoucherPrefill {
  /** The voucher's job id when the caller is on it, else null. */
  jobId: string | null;
  sections: SectionPrefill[];
  /** Back-To-Back B job: the voucher replacement A was handed out on (the parent job's); absent otherwise. */
  handOverVoucherId?: number;
}

/** A replacement stage that compares with a hand-over stage (exchange Replacement · In). */
const takesReplacementBack = (template: VoucherTemplate): boolean =>
  template.sections.some((s) => s.condition?.vehicle === 'REPLACEMENT' && s.condition.baselineFrom);

/**
 * The Back-To-Back hand-over voucher of the caller's own job, or null. Never
 * fatal: a failed read is logged and the voucher keeps its own hand-over only.
 */
async function handOverVoucherOf(pool: Pool, jobId: string | null, template: VoucherTemplate): Promise<number | null> {
  if (!jobId || !takesReplacementBack(template)) return null;
  try {
    return await backToBackHandOverVoucherId(pool, jobId);
  } catch (error) {
    console.error('[vehicle-condition] Back-To-Back hand-over lookup failed', { jobId }, error);
    return null;
  }
}

export async function loadVoucherPrefill(
  pool: Pool,
  template: VoucherTemplate,
  voucher: VoucherRef,
  mobileUser: MobileUser,
  opts: VoucherPrefillOptions = {},
): Promise<VoucherPrefill> {
  const ownJob = voucher.jobId ? (await callerJobAccess(pool, voucher.jobId, mobileUser)) === 'OK' : false;
  const jobId = ownJob ? voucher.jobId : null;
  const wantReadings = opts.withReadings ?? true;
  const [job, readings, signedPlates, handOverVoucherId] = await Promise.all([
    jobId ? loadPrefillJob(pool, jobId) : Promise.resolve(null),
    jobId && wantReadings ? listLatestReadings(pool, jobId, opts.visitSeq ?? null) : Promise.resolve([]),
    // The caller owns this voucher (the routes check), so its signed stages are theirs to read.
    voucher.id != null ? loadSignedStagePlates(pool, voucher.id) : Promise.resolve(new Map<string, string>()),
    handOverVoucherOf(pool, jobId, template),
  ]);
  // Back-To-Back B job: A's plate as the parent voucher signed it out (the caller is on this job).
  const handOverPlates = handOverVoucherId != null && handOverVoucherId !== voucher.id
    ? await loadSignedStagePlates(pool, handOverVoucherId)
    : new Map<string, string>();
  // A manual voucher started without a plate: the plate the CCR typed into the form.
  const typedPlates = typedPlatesFor(template, voucher.formData);
  const plates = platesFor(template, voucher.vehicleNumber, job, typedPlates, new Map([...handOverPlates, ...signedPlates]));
  // Agreement + customer email only for the caller's own job, never a manual or foreign voucher.
  const [fleet, agreements] = await Promise.all([
    loadFleetInfo(pool, plates),
    ownJob ? loadAgreements(pool, plates) : Promise.resolve(new Map()),
  ]);
  const sections = buildPrefill({ template, voucherVehicleNumber: voucher.vehicleNumber, job, fleet, agreements, readings, typedPlates, signedPlates, handOverPlates });
  return { jobId, sections, ...(handOverVoucherId != null && handOverVoucherId !== voucher.id ? { handOverVoucherId } : {}) };
}

export interface SectionContext {
  vehicleNumber: string | null;
  diagramType: DiagramType;
  chassisNo: string | null;
  agreementNo: string | null;
  jobId: string | null;
  visitSeq: number | null;
  /** Back-To-Back B job: the voucher replacement A was handed out on; absent otherwise. */
  handOverVoucherId?: number;
}

/** Null when the section has no condition hook on the template. */
export async function resolveSectionContext(
  pool: Pool,
  template: VoucherTemplate,
  voucher: VoucherRef,
  sectionKey: string,
  mobileUser: MobileUser,
  visitSeq: number | null = null,
): Promise<SectionContext | null> {
  if (!template.sections.some((s) => s.key === sectionKey && s.condition)) return null;
  const { jobId, sections, handOverVoucherId } = await loadVoucherPrefill(pool, template, voucher, mobileUser, { withReadings: false });
  const hit = sections.find((s) => s.sectionKey === sectionKey);
  if (!hit) return null;
  return {
    vehicleNumber: hit.vehicleNumber,
    diagramType: hit.diagramType,
    chassisNo: hit.chassisNo,
    agreementNo: hit.agreementNo,
    jobId,
    visitSeq: jobId ? visitSeq : null,
    ...(handOverVoucherId != null ? { handOverVoucherId } : {}),
  };
}
