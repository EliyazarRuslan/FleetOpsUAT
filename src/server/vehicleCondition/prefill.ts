// Vehicle-condition prefill (spec 2026-10-21 §6.1): per condition-bearing
// voucher section, which vehicle it is about, its diagram, agreement,
// customer email and the latest dashboard reading. Pure assembly — the DB
// reads live in prefillQueries.ts.
import { z } from 'zod';
import type { DiagramType, SectionConditionSpec } from '@/lib/vehicleCondition/types';
import { diagramTypeFor } from '@/lib/vehicleCondition/diagrams';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { rentalLegOf } from '@/lib/vehicleVouchers/rentalLegs';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import type { ReadingCheckpoint, ReadingRole } from '@/lib/vehicleReadings';
import type { LatestReading } from '@/server/vehicleReadings/latest';

export interface PrefillJob {
  vehicleNumber: string | null;
  vehicleModel: string | null;
  replacementVehicle: string | null;
  replacementVehicleModel: string | null;
  userEmail: string | null;
}

export interface FleetInfo {
  vehicleType: string | null;
  model: string | null;
}

export interface AgreementInfo {
  agreementNo: string | null;
  customerEmail: string | null;
}

export interface PrefillReading {
  checkpoint: ReadingCheckpoint;
  odometer: number;
  energy: LatestReading['energy'];
  fuelEighths: number | null;
  batteryPct: number | null;
  capturedAt: string;
}

export interface SectionPrefill {
  sectionKey: string;
  role: SectionConditionSpec['role'];
  vehicle: SectionConditionSpec['vehicle'];
  vehicleNumber: string | null;
  vehicleModel: string | null;
  diagramType: DiagramType;
  /** Not held in fc_fleet_listing / vehicles today — always null until a source exists. */
  chassisNo: string | null;
  agreementNo: string | null;
  customerEmail: string | null;
  readings: PrefillReading | null;
}

export interface PrefillInput {
  template: VoucherTemplate;
  /** Voucher's own plate — the PRIMARY vehicle when there is no job. */
  voucherVehicleNumber: string | null;
  job: PrefillJob | null;
  fleet: ReadonlyMap<string, FleetInfo>;
  agreements: ReadonlyMap<string, AgreementInfo>;
  readings: readonly LatestReading[];
  /**
   * Plates the CCR typed into each section's vehicle-number field (stored
   * form data, see typedPlatesFor) — the fallback when neither the job nor the
   * voucher row names the vehicle (a manual voucher started with no plate).
   */
  typedPlates?: ReadonlyMap<string, string>;
  /**
   * sectionKey → the plate this voucher's SIGNED stages were saved with. A
   * stage that takes a vehicle back (`baselineFrom`) is about the vehicle its
   * hand-over stage recorded, whatever the job says now: the office releases
   * (or swaps) a replacement on the job once it is back.
   */
  signedPlates?: ReadonlyMap<string, string>;
  /**
   * Back-To-Back B job (task 4 (c)): sectionKey → plate of the SIGNED stages of
   * the voucher replacement A was really handed out on (the parent job's). The
   * B job's replacement stage coming back takes A's plate from there when its
   * own hand-over stage is not signed (it is waived on a B job).
   */
  handOverPlates?: ReadonlyMap<string, string>;
}

const emailSchema = z.email().max(254);

/** Trimmed, lower-cased email when it is a valid address; else null. */
export function validEmail(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim().toLowerCase();
  return v && emailSchema.safeParse(v).success ? v : null;
}

export const plateKey = (p: string | null | undefined): string => (p ?? '').trim().toUpperCase();

/**
 * Reading preference per (role, vehicle), first hit wins:
 *   CHECK_OUT / CHECKLIST · REPLACEMENT → REPLACEMENT HANDOVER, then START
 *   CHECK_OUT · PRIMARY                 → USER RETURN (the hand-back), then START, then COLLECTED
 *   CHECKLIST · PRIMARY                 → USER START, then COLLECTED
 *   CHECK_IN  · REPLACEMENT             → REPLACEMENT RETURN
 *   CHECK_IN  · PRIMARY                 → newest USER reading of any checkpoint
 * A reading saved with another plate than the section's is never taken (R1: on
 * an Open-Close trip the Start reading is the outgoing car's, not the Close's);
 * readings saved without a plate, or a section with none, are not filtered.
 */
const PREFERENCE: Record<string, readonly ReadingCheckpoint[] | 'LATEST'> = {
  'CHECK_OUT:REPLACEMENT': ['HANDOVER', 'START'],
  'CHECKLIST:REPLACEMENT': ['HANDOVER', 'START'],
  'CHECK_OUT:PRIMARY': ['RETURN', 'START', 'COLLECTED'],
  'CHECKLIST:PRIMARY': ['START', 'COLLECTED'],
  'CHECK_IN:REPLACEMENT': ['RETURN'],
  'CHECK_IN:PRIMARY': 'LATEST',
};

export function selectReading(
  spec: SectionConditionSpec, readings: readonly LatestReading[], plate: string | null = null,
): PrefillReading | null {
  const role: ReadingRole = spec.vehicle === 'REPLACEMENT' ? 'REPLACEMENT' : 'USER';
  const sectionPlate = normalizeVehiclePlate(plate ?? '');
  const otherCar = (r: LatestReading): boolean =>
    sectionPlate !== '' && Boolean(r.vehicleNo?.trim()) && normalizeVehiclePlate(r.vehicleNo ?? '') !== sectionPlate;
  const mine = readings.filter((r) => r.role === role && !otherCar(r));
  const pref = PREFERENCE[`${spec.role}:${spec.vehicle}`];
  const hit = pref === 'LATEST'
    ? mine.toSorted((a, b) => b.capturedAt.localeCompare(a.capturedAt))[0]
    : pref?.map((cp) => mine.find((r) => r.checkpoint === cp)).find(Boolean);
  if (!hit) return null;
  const { checkpoint, odometer, energy, fuelEighths, batteryPct, capturedAt } = hit;
  return { checkpoint, odometer, energy, fuelEighths, batteryPct, capturedAt };
}

/**
 * sectionKey → the plate typed into that section's `prefill: 'vehicleNumber'`
 * field (trimmed, non-empty only). Mirrors the editor's plateOf() display rule.
 */
export function typedPlatesFor(template: VoucherTemplate, formData: Readonly<Record<string, unknown>> | null | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const section of template.sections) {
    const field = section.fields.find((f) => f.prefill === 'vehicleNumber');
    const raw = field ? formData?.[`${section.key}.${field.key}`] : undefined;
    if (typeof raw === 'string' && raw.trim()) out.set(section.key, raw.trim());
  }
  return out;
}

/**
 * sectionKey → the plate a condition-bearing section is about, from what the
 * CCR typed: its own plate field; else the plate typed in another section of
 * the same vehicle; else (PRIMARY only) a plate typed in a section without a
 * condition (the rental `details`); else null. A replacement never borrows the
 * customer's plate.
 */
export function platesBySection(template: VoucherTemplate, typed: ReadonlyMap<string, string>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const section of template.sections) {
    const spec = section.condition;
    if (!spec) continue;
    const own = typed.get(section.key);
    const sameVehicle = template.sections.find((s) => s.condition?.vehicle === spec.vehicle && typed.has(s.key));
    const general = spec.vehicle === 'PRIMARY' ? template.sections.find((s) => !s.condition && typed.has(s.key)) : undefined;
    out[section.key] = own ?? (sameVehicle ? typed.get(sameVehicle.key) : undefined) ?? (general ? typed.get(general.key) : undefined) ?? null;
  }
  return out;
}

function sectionVehicle(
  spec: SectionConditionSpec, typedPlate: string | null, input: PrefillInput,
): { plate: string | null; model: string | null } {
  const { job } = input;
  // The vehicle coming back is the one this voucher handed over, once that stage is signed.
  const handedOver = (spec.baselineFrom ? input.signedPlates?.get(spec.baselineFrom)?.trim() : '') || null;
  if (spec.vehicle === 'REPLACEMENT') {
    // A B job's replacement went out on the parent job's voucher.
    const parentHandOver = (spec.baselineFrom ? input.handOverPlates?.get(spec.baselineFrom)?.trim() : '') || null;
    const plate = handedOver || parentHandOver || job?.replacementVehicle?.trim() || typedPlate || null;
    const live = plate ? input.fleet.get(plateKey(plate))?.model : null;
    // The job's model snapshot only describes the replacement the job names now.
    const snapshot = plateKey(plate) === plateKey(job?.replacementVehicle) ? job?.replacementVehicleModel?.trim() : null;
    return { plate, model: live?.trim() || snapshot || null };
  }
  const plate = handedOver || primaryPlateOf(input.template, input.voucherVehicleNumber, job) || typedPlate || null;
  const fleetModel = plate ? input.fleet.get(plateKey(plate))?.model : null;
  // The job's model snapshot only describes the job's own car.
  const jobCar = !job?.vehicleNumber?.trim() || samePlate(plate, job.vehicleNumber);
  return { plate, model: (jobCar ? job?.vehicleModel?.trim() : null) || fleetModel?.trim() || null };
}

/**
 * The customer's car a voucher is about: the job's vehicle, else the voucher's
 * own plate. A one-leg Close is the other way round — on an Open-Close trip
 * the job names the car going out, while the Close is about the car coming
 * back, whose plate the voucher holds (rental voucher split, C1).
 */
function primaryPlateOf(template: VoucherTemplate, voucherVehicleNumber: string | null, job: PrefillJob | null): string | null {
  const own = voucherVehicleNumber?.trim() || null;
  const jobs = job?.vehicleNumber?.trim() || null;
  const closesOtherCar = rentalLegOf(template.id) === 'close' && own !== null && !samePlate(own, jobs);
  return closesOtherCar ? own : jobs || own;
}

/** Two plates name the same car once spaces, hyphens and case are set aside. */
const samePlate = (a: string | null | undefined, b: string | null | undefined): boolean =>
  normalizeVehiclePlate(a ?? '') === normalizeVehiclePlate(b ?? '');

/** Plates the loaders must look up (fleet + agreements), de-duplicated. */
export function platesFor(
  template: VoucherTemplate, voucherVehicleNumber: string | null, job: PrefillJob | null,
  typedPlates?: ReadonlyMap<string, string>,
  signedPlates?: ReadonlyMap<string, string>,
): string[] {
  const out = new Set<string>();
  const primary = plateKey(primaryPlateOf(template, voucherVehicleNumber, job));
  if (primary) out.add(primary);
  for (const p of [...(typedPlates?.values() ?? []), ...(signedPlates?.values() ?? [])]) if (plateKey(p)) out.add(plateKey(p));
  const wantsReplacement = template.sections.some((s) => s.condition?.vehicle === 'REPLACEMENT');
  const replacement = plateKey(job?.replacementVehicle);
  if (wantsReplacement && replacement) out.add(replacement);
  return [...out];
}

export function buildPrefill(input: PrefillInput): SectionPrefill[] {
  const primaryPlate = plateKey(primaryPlateOf(input.template, input.voucherVehicleNumber, input.job));
  const primaryAgreement = input.agreements.get(primaryPlate);
  const typedBySection = platesBySection(input.template, input.typedPlates ?? new Map());
  return input.template.sections.flatMap((section) => {
    const spec = section.condition;
    if (!spec) return [];
    const { plate, model } = sectionVehicle(spec, typedBySection[section.key] ?? null, input);
    const key = plateKey(plate);
    const agreement = key ? input.agreements.get(key) : undefined;
    const customerEmail =
      validEmail(input.job?.userEmail) ??
      validEmail(agreement?.customerEmail) ??
      validEmail(primaryAgreement?.customerEmail);
    return [{
      sectionKey: section.key,
      role: spec.role,
      vehicle: spec.vehicle,
      vehicleNumber: plate,
      vehicleModel: model,
      diagramType: diagramTypeFor(key ? input.fleet.get(key)?.vehicleType : null, input.template.vehicleClass ?? undefined),
      chassisNo: null,
      agreementNo: agreement?.agreementNo?.trim() || null,
      customerEmail,
      readings: selectReading(spec, input.readings, plate),
    }];
  });
}
