/**
 * Job marking — which voucher form a detailing job takes and which stage is
 * "now". Pure rules, client-safe: no DB or server imports.
 */
import { templateIdFor, vehicleClassOf, type RentalFamilyId } from '@/lib/vehicleVouchers/families';
import { findVoucherTemplate, VOUCHER_TEMPLATES } from '@/lib/vehicleVouchers/registry';
import type { RentalLeg } from '@/lib/vehicleVouchers/rentalLegs';
import type { VehicleClass, VoucherTypeId } from '@/lib/vehicleVouchers/types';
import { SERVICE_BREAKDOWN_TYPE } from '@/lib/vehicleVouchers/breakdownTemplate';
import type { VehicleOutcomeCode } from '@/lib/recoveries/vehicleOutcome';

const CUST_IN = 'cust-in';
const REPL_OUT = 'repl-out';
const CUST_OUT = 'cust-out';
const REPL_IN = 'repl-in';
const RENTAL_OPEN = 'open';
const RENTAL_CLOSE = 'close';

/** The fields of a DetailingCard these rules read. */
export interface JobFacts {
  isOpenRental: boolean;
  vehicleType?: string | null;
  replacementVehicle: string | null;
  replacementDecision: string | null;
  status: string | null;
  /** The caller's current visit, from workshopPairs (mine && !completed && !unsuccessful), or null. */
  visit: JobVisit | null;
  /**
   * The return-moment stages may be marked: a rental job has a Close Rental
   * visit; any other job was marked RTR. Absent = open (callers that do not
   * gate, e.g. the server).
   */
  returnStagesOpen?: boolean;
  /** A recovery (breakdown) job — its outcome can switch it to the Service Breakdown Form. */
  isRecovery?: boolean;
  /** The SRT's Vehicle outcome pick on the job form (not yet filed); null = not picked. */
  vehicleOutcome?: VehicleOutcomeCode | null;
  /**
   * The job only brings a vehicle back (every visit is "Returning of
   * Vehicle" — isReturnOnlyJob): its exchange form has no collection stages.
   * Absent = false.
   */
  returnOnly?: boolean;
}

export interface JobVisit {
  collected: boolean;
  delivered: boolean;
  returned: boolean;
  /** The visit's rental leg: an Open Rental delivery, a Close Rental collection, or neither. */
  rentalLeg: 'open' | 'close' | null;
  /**
   * An Open-Close trip: one visit delivers the new rental car and takes the
   * old one back, so both rental stages belong to it (leg stays 'open').
   * Absent = false.
   */
  openClose?: boolean;
}

/** The job's voucher as the phone needs it. Shared by the server route and the client hook. */
export interface JobVoucherRef {
  id: number;
  voucherNo: string;
  voucherType: string;
  status: string;
}

/** Which kind of form a job takes. A rental job must still be asked short- or long-term. */
export const JOB_FORM_KINDS = ['exchange', 'rental', 'breakdown'] as const;
export type JobFormKind = (typeof JOB_FORM_KINDS)[number];

/**
 * Which form the job takes: rental for an open rental; the Service Breakdown
 * Form for a recovery the SRT marked Fixed on site or Outsourced; otherwise
 * (including a recovery with no outcome picked yet) the exchange form.
 */
export function jobFormKind(job: JobFacts): JobFormKind {
  if (job.isOpenRental) return 'rental';
  const breakdownOutcome = job.vehicleOutcome === 'RETURNED' || job.vehicleOutcome === 'OUTSOURCED';
  return job.isRecovery && breakdownOutcome ? 'breakdown' : 'exchange';
}

/** The one template of a kind that needs no class question. */
const CLASSLESS_TYPE: Record<'breakdown', VoucherTypeId> = { breakdown: SERVICE_BREAKDOWN_TYPE };

export function jobVoucherTypeForKind(kind: 'breakdown'): VoucherTypeId {
  return CLASSLESS_TYPE[kind];
}

/** The form kind of a stored `voucher_type`; null for anything else (pre-open, retired, unknown). */
export function formKindOf(voucherType: string): JobFormKind | null {
  const category = findVoucherTemplate(voucherType)?.category;
  if (category === 'EXCHANGE') return 'exchange';
  if (category === 'RENTAL') return 'rental';
  if (category === 'BREAKDOWN') return 'breakdown';
  return null;
}

/** The template ids of one kind of form, from the registry — the only vouchers a job of that kind is marked on. */
export function voucherTypesOf(kind: JobFormKind): readonly VoucherTypeId[] {
  return VOUCHER_TEMPLATES.filter((template) => formKindOf(template.id) === kind).map((template) => template.id);
}

export function jobHasReplacement(job: JobFacts): boolean {
  return (job.replacementVehicle ?? '').trim() !== '' && job.replacementDecision !== 'NONE';
}

/**
 * The rental vouchers a visit touches: an Open-Close trip works both, an Open
 * or Close Rental visit its own leg, any other visit none.
 */
export function visitRentalLegs(job: JobFacts): RentalLeg[] {
  const visit = job.visit;
  if (!visit || visit.rentalLeg === null) return [];
  if (visit.rentalLeg === 'open' && visit.openClose === true) return ['open', 'close'];
  return [visit.rentalLeg];
}

/** The rental leg whose voucher holds a stage (`open` / `close`); null for any other section. */
export function stageVoucherLeg(sectionKey: string): RentalLeg | null {
  if (sectionKey === RENTAL_OPEN) return 'open';
  if (sectionKey === RENTAL_CLOSE) return 'close';
  return null;
}

/** The template id for the job; null means ask Passenger or Commercial. A rental family needs its leg. */
export function jobVoucherType(
  family: RentalFamilyId,
  job: JobFacts,
  asked?: VehicleClass,
  leg?: RentalLeg,
): VoucherTypeId | null {
  return templateIdFor(family, asked ?? vehicleClassOf(job.vehicleType), leg);
}

export interface JobStage {
  sectionKey: string;
  label: string;
  moment: 'collection' | 'return';
}

const EXCHANGE_STAGES: readonly JobStage[] = [
  { sectionKey: CUST_IN, label: 'Customer car · In', moment: 'collection' },
  { sectionKey: REPL_OUT, label: 'Replacement · Out', moment: 'collection' },
  { sectionKey: CUST_OUT, label: 'Customer car · Out', moment: 'return' },
  { sectionKey: REPL_IN, label: 'Replacement · In', moment: 'return' },
];

const RENTAL_STAGES: readonly JobStage[] = [
  { sectionKey: RENTAL_OPEN, label: 'Open rental', moment: 'collection' },
  { sectionKey: RENTAL_CLOSE, label: 'Close rental', moment: 'return' },
];

/** The exchange form's replacement-vehicle stages. */
export const REPLACEMENT_STAGE_KEYS: ReadonlySet<string> = new Set([REPL_OUT, REPL_IN]);

/** The exchange form's stage that records one vehicle at one moment (customer car at collection = `cust-in`). */
export function exchangeStageKey(vehicle: 'customer' | 'replacement', moment: JobStage['moment']): string {
  const wanted = vehicle === 'replacement';
  // Every vehicle has a stage at both moments, so the fallback is never taken.
  return EXCHANGE_STAGES.find((s) => s.moment === moment && REPLACEMENT_STAGE_KEYS.has(s.sectionKey) === wanted)?.sectionKey ?? CUST_IN;
}

/**
 * The stages the CCR marks and signs: a rental's two; an exchange form's four,
 * less the replacement ones when the job takes no replacement and less the
 * collection ones on a return-only job.
 */
export function jobStages(kind: JobFormKind, job: JobFacts): JobStage[] {
  if (kind === 'breakdown') return [];
  if (kind === 'rental') return [...RENTAL_STAGES];
  return EXCHANGE_STAGES.filter(
    (s) =>
      (jobHasReplacement(job) || !REPLACEMENT_STAGE_KEYS.has(s.sectionKey)) &&
      !(job.returnOnly === true && s.moment === 'collection'),
  );
}

/** The exchange form's collection-moment stages (customer car in + replacement out) — left out on a return-only job. */
export const EXCHANGE_COLLECTION_STAGE_KEYS: ReadonlySet<string> = new Set(
  EXCHANGE_STAGES.filter((s) => s.moment === 'collection').map((s) => s.sectionKey),
);

/** A collection stage is always open; a return one once {@link JobFacts.returnStagesOpen}. */
export function stageOpen(stage: JobStage, job: JobFacts): boolean {
  return stage.moment === 'collection' || job.returnStagesOpen !== false;
}

/** Section keys of a form kind's return-moment stages (exchange: customer car out + replacement in; rental: close). */
export function returnStageKeys(kind: JobFormKind): ReadonlySet<string> {
  if (kind === 'breakdown') return new Set();
  const stages = kind === 'rental' ? RENTAL_STAGES : EXCHANGE_STAGES;
  return new Set(stages.filter((s) => s.moment === 'return').map((s) => s.sectionKey));
}

/** Why a closed stage is closed, in the chip: rental waits for Close Rental, the rest for RTR. */
export function closedStageLine(job: JobFacts): string {
  return jobFormKind(job) === 'rental' ? 'Opens at Close Rental' : 'Opens after RTR';
}

/**
 * The first stage of the moment the job is at: return once ready/returned,
 * else collection. A rental job's Close Rental visit takes the vehicle back,
 * so it is at the return moment (the close stage) from its start; so is a
 * return-only job, which has no collection stage.
 */
export function currentStageKey(stages: readonly JobStage[], job: JobFacts): string | null {
  const closingRental = jobFormKind(job) === 'rental' && job.visit?.rentalLeg === 'close';
  const atReturn = closingRental || job.returnOnly === true || job.status === 'READY_RETURN' || job.visit?.returned === true;
  const moment = atReturn ? 'return' : 'collection';
  return stages.find((s) => s.moment === moment)?.sectionKey ?? null;
}
