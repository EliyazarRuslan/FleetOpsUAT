// Vehicle-condition prefill (spec 2026-10-21 §6.1): per condition-bearing
// voucher section, which vehicle it is about, its diagram, agreement,
// customer email and the latest dashboard reading. Pure assembly — the DB
// reads live in prefillQueries.ts.
import { z } from 'zod';
import type { DiagramType, SectionConditionSpec } from '@/lib/vehicleCondition/types';
import { diagramTypeFor } from '@/lib/vehicleCondition/diagrams';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';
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
 *   CHECK_OUT / CHECKLIST · PRIMARY     → USER START, then COLLECTED
 *   CHECK_IN  · REPLACEMENT             → REPLACEMENT RETURN
 *   CHECK_IN  · PRIMARY                 → newest USER reading of any checkpoint
 */
const PREFERENCE: Record<string, readonly ReadingCheckpoint[] | 'LATEST'> = {
  'CHECK_OUT:REPLACEMENT': ['HANDOVER', 'START'],
  'CHECKLIST:REPLACEMENT': ['HANDOVER', 'START'],
  'CHECK_OUT:PRIMARY': ['START', 'COLLECTED'],
  'CHECKLIST:PRIMARY': ['START', 'COLLECTED'],
  'CHECK_IN:REPLACEMENT': ['RETURN'],
  'CHECK_IN:PRIMARY': 'LATEST',
};

export function selectReading(spec: SectionConditionSpec, readings: readonly LatestReading[]): PrefillReading | null {
  const role: ReadingRole = spec.vehicle === 'REPLACEMENT' ? 'REPLACEMENT' : 'USER';
  const mine = readings.filter((r) => r.role === role);
  const pref = PREFERENCE[`${spec.role}:${spec.vehicle}`];
  const hit = pref === 'LATEST'
    ? mine.toSorted((a, b) => b.capturedAt.localeCompare(a.capturedAt))[0]
    : pref?.map((cp) => mine.find((r) => r.checkpoint === cp)).find(Boolean);
  if (!hit) return null;
  const { checkpoint, odometer, energy, fuelEighths, batteryPct, capturedAt } = hit;
  return { checkpoint, odometer, energy, fuelEighths, batteryPct, capturedAt };
}

function sectionVehicle(spec: SectionConditionSpec, input: PrefillInput): { plate: string | null; model: string | null } {
  const { job } = input;
  if (spec.vehicle === 'REPLACEMENT') {
    const plate = job?.replacementVehicle?.trim() || null;
    const live = plate ? input.fleet.get(plateKey(plate))?.model : null;
    return { plate, model: live?.trim() || job?.replacementVehicleModel?.trim() || null };
  }
  const plate = job?.vehicleNumber?.trim() || input.voucherVehicleNumber?.trim() || null;
  const fleetModel = plate ? input.fleet.get(plateKey(plate))?.model : null;
  return { plate, model: job?.vehicleModel?.trim() || fleetModel?.trim() || null };
}

/** Plates the loaders must look up (fleet + agreements), de-duplicated. */
export function platesFor(template: VoucherTemplate, voucherVehicleNumber: string | null, job: PrefillJob | null): string[] {
  const out = new Set<string>();
  const primary = plateKey(job?.vehicleNumber || voucherVehicleNumber);
  if (primary) out.add(primary);
  const wantsReplacement = template.sections.some((s) => s.condition?.vehicle === 'REPLACEMENT');
  const replacement = plateKey(job?.replacementVehicle);
  if (wantsReplacement && replacement) out.add(replacement);
  return [...out];
}

export function buildPrefill(input: PrefillInput): SectionPrefill[] {
  const primaryPlate = plateKey(input.job?.vehicleNumber || input.voucherVehicleNumber);
  const primaryAgreement = input.agreements.get(primaryPlate);
  return input.template.sections.flatMap((section) => {
    const spec = section.condition;
    if (!spec) return [];
    const { plate, model } = sectionVehicle(spec, input);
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
      readings: selectReading(spec, input.readings),
    }];
  });
}
