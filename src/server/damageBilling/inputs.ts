// Everything the pricing engine needs for one close-rental CHECK_IN condition
// (spec 2026-10-26 §6, §7). Reads only — the condition must already be locked
// (customer signed), so the source data no longer moves.
//
// Sources: the condition + marks + photos and its baseline (vehicle condition
// readers, compareWith for fuel / EV / km), the Close voucher's form_data
// (cleanliness, missing keys / accessories — present on the Open leg AND
// missing on the Close leg, both read from the same voucher's form_data —
// and warning lights; present/missing read from the template registry), fc_fleet_listing.model → price table, and
// the agreement → customer code + name.
import { sql } from '@/lib/db';
import { priceTableForVehicle, type VehiclePriceTableGuess } from '@/lib/damageBilling/brands';
import { conditionCleanlinessFrom } from '@/lib/damageBilling/cleanliness';
import type { EngineChecklist, EngineCompare, EngineMark } from '@/lib/damageBilling/engine';
import { MISSING_ITEM_RATE_CODES } from '@/lib/damageBilling/engineTypes';
import {
  VOUCHER_TEMPLATES, voucherFieldValueKey, WARNING_LIGHTS_FIELD_KEY, WARNING_LIGHTS_ON, withDamageBillingFields,
} from '@/lib/vehicleVouchers/registry';
import type { VoucherFormData, VoucherSection } from '@/lib/vehicleVouchers/types';
import type { CompareResult } from '@/lib/vehicleCondition/compare';
import type { DiagramType, EnergyKind } from '@/lib/vehicleCondition/types';
import { compareWith } from '@/server/vehicleCondition/api';
import { PLATE_NORM_SQL, readConditionDetail, type ConditionDetailDto } from '@/server/vehicleCondition/rows';
import { parseFormData } from '@/server/vehicleVoucherForms/voucherRows';
import { isSafePhotoUrl } from '@/server/vehicleHistory/util';
import { rows, trimmedOrNull } from '@/server/vendorPortal/sqlRows';
import { DamageBillingError } from './errors';
import type { Exec } from './txn';

/** The Close Rental leg of a rental voucher (registry: role CHECK_IN, baseline 'open'). */
export const CLOSE_SECTION_KEY = 'close';
/** The Open Rental leg: a missing key / accessory is billed only if it was present here (D3). */
export const OPEN_SECTION_KEY = 'open';

const RENTAL_TEMPLATES = VOUCHER_TEMPLATES.filter((t) => t.category === 'RENTAL');
export const RENTAL_VOUCHER_TYPES: readonly string[] = RENTAL_TEMPLATES.map((t) => t.id);

/** Voucher item keys the engine prices when missing (remoteKeySet, spareTyre, …). */
export const MISSING_ITEM_KEYS: readonly string[] = Object.keys(MISSING_ITEM_RATE_CODES);

/**
 * A checklist item's first option is "present" (YES); every other listed
 * option is "missing" (NO / MISSING). Unanswered or unknown values are not missing.
 */
export function isMissingAnswer(options: readonly string[] | undefined, value: unknown): boolean {
  if (!options || options.length < 2 || typeof value !== 'string') return false;
  const v = value.trim().toUpperCase();
  return v !== options[0] && options.slice(1).includes(v);
}

/** Every "missing" answer any rental Close leg uses, per item key (feeds the list query). */
export const MISSING_ANSWERS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  MISSING_ITEM_KEYS.map((key) => {
    const answers = new Set<string>();
    for (const t of RENTAL_TEMPLATES) {
      const field = t.sections.find((s) => s.key === CLOSE_SECTION_KEY)?.fields.find((f) => f.key === key);
      field?.options?.slice(1).forEach((o) => answers.add(o));
    }
    return [key, [...answers]];
  }),
);

/** Every Open-leg "present" answer (the first option) per item key (feeds the list query, D3). */
export const PRESENT_ANSWERS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  MISSING_ITEM_KEYS.map((key) => {
    const answers = new Set<string>();
    for (const t of RENTAL_TEMPLATES) {
      const first = t.sections.find((s) => s.key === OPEN_SECTION_KEY)?.fields.find((f) => f.key === key)?.options?.[0];
      if (first) answers.add(first);
    }
    return [key, [...answers]];
  }),
);

function sectionOf(voucherType: string, key: string): VoucherSection | null {
  const t = RENTAL_TEMPLATES.find((x) => x.id === voucherType);
  if (!t) return null;
  return withDamageBillingFields(t, true).sections.find((s) => s.key === key) ?? null;
}

export const closeSectionOf = (voucherType: string): VoucherSection | null => sectionOf(voucherType, CLOSE_SECTION_KEY);
export const openSectionOf = (voucherType: string): VoucherSection | null => sectionOf(voucherType, OPEN_SECTION_KEY);

/** The item's answer is its first option ("present": YES). Unanswered or unknown values are not present. */
export function isPresentAnswer(options: readonly string[] | undefined, value: unknown): boolean {
  return Boolean(options?.length) && typeof value === 'string' && value.trim().toUpperCase() === options![0];
}

/**
 * Cleanliness / missing items / warning lights from the voucher answers. A key
 * or accessory is billed as missing only when the Open leg recorded it present
 * AND the Close leg records it missing (user decision D3) — an Open answer that
 * is absent or unknown never bills (the customer may never have had it).
 */
export function checklistFrom(
  section: VoucherSection, data: VoucherFormData, conditionCleanliness: string | null, openSection: VoucherSection | null,
): EngineChecklist {
  const missingItems = MISSING_ITEM_KEYS.filter((key) => {
    const field = section.fields.find((f) => f.key === key);
    const openField = openSection?.fields.find((f) => f.key === key);
    return field !== undefined && openField !== undefined
      && isPresentAnswer(openField.options, data[voucherFieldValueKey(openSection!.key, key)])
      && isMissingAnswer(field.options, data[voucherFieldValueKey(section.key, key)]);
  });
  const stored = conditionCleanliness?.trim().toUpperCase();
  const cleanliness = stored === 'CLEAN' || stored === 'DIRTY' || stored === 'ACCEPTABLE'
    ? stored
    : conditionCleanlinessFrom(data, section.key);
  const hasLights = section.fields.some((f) => f.key === WARNING_LIGHTS_FIELD_KEY);
  const warningLights = hasLights && data[voucherFieldValueKey(section.key, WARNING_LIGHTS_FIELD_KEY)] === WARNING_LIGHTS_ON;
  return { cleanliness, missingItems, warningLights };
}

export interface EvidencePhoto {
  id: string;
  markId: string | null;
  kind: string;
  angle: string | null;
  url: string;
  takenAt: string | null;
}

export interface AssessmentMark extends EngineMark {
  note: string;
  x: number;
  y: number;
}

export interface AssessmentInputs {
  conditionId: string;
  voucherId: number;
  voucherType: string;
  vehicleNumber: string;
  diagramType: DiagramType;
  capturedAt: string | null;
  lockedAt: string | null;
  baselineConditionId: string | null;
  /** When the CHECK_OUT baseline was captured (the settlement's check-out date). */
  checkOutAt: string | null;
  readings: {
    out: { odometerKm: number | null; energy: EnergyKind | null; fuelEighths: number | null; batteryPct: number | null } | null;
    in: { odometerKm: number | null; energy: EnergyKind | null; fuelEighths: number | null; batteryPct: number | null };
  };
  /** NEW marks only — check-out (PRE_EXISTING) marks are never charged. */
  marks: AssessmentMark[];
  compare: EngineCompare;
  compareDetail: CompareResult;
  checklist: EngineChecklist;
  vehicle: VehiclePriceTableGuess & { model: string | null };
  agreementNo: string | null;
  customerCode: string | null;
  customerName: string | null;
  /** NEW-mark photos first, then the walk-around set. */
  photos: EvidencePhoto[];
}

const readingsOf = (c: ConditionDetailDto) => ({
  odometerKm: c.odometerKm, energy: c.energy, fuelEighths: c.fuelEighths, batteryPct: c.batteryPct,
});

async function readVoucher(exec: Exec, voucherId: number) {
  const r = rows(await exec().input('id', sql.Int, voucherId).query(
    'SELECT id, voucher_type, company, form_data FROM fc_vehicle_voucher_forms WHERE id = @id',
  ))[0];
  return r ? { type: String(r.voucher_type ?? ''), company: trimmedOrNull(r.company), data: parseFormData(r.form_data) } : null;
}

async function readFleetModel(exec: Exec, plate: string): Promise<string | null> {
  const r = rows(await exec().input('plate', sql.NVarChar(50), plate).query(
    `SELECT TOP 1 fl.model FROM fc_fleet_listing fl WHERE ${PLATE_NORM_SQL('fl.vehicle_no')} = @plate`,
  ))[0];
  return trimmedOrNull(r?.model);
}

async function readCustomer(exec: Exec, agreementNo: string | null): Promise<{ code: string | null; name: string | null }> {
  if (!agreementNo) return { code: null, name: null };
  const r = rows(await exec().input('agreement', sql.NVarChar(50), agreementNo).query(`
    SELECT TOP 1 a.customer_code, cu.customer_name
    FROM fc_agreements a LEFT JOIN fc_customers cu ON cu.customer_code = a.customer_code
    WHERE a.agreement = @agreement
    ORDER BY a.startdate DESC`))[0];
  return { code: trimmedOrNull(r?.customer_code), name: trimmedOrNull(r?.customer_name) };
}

function evidence(detail: ConditionDetailDto, newMarkIds: ReadonlySet<string>): EvidencePhoto[] {
  const safe = detail.photos.filter((p) => isSafePhotoUrl(p.url));
  const toRef = (p: (typeof safe)[number]): EvidencePhoto => ({
    id: p.id, markId: p.markId, kind: p.kind, angle: p.angle, url: p.url, takenAt: p.takenAt,
  });
  return [
    ...safe.filter((p) => p.markId !== null && newMarkIds.has(p.markId)).map(toRef),
    ...safe.filter((p) => p.kind === 'WALKAROUND').map(toRef),
  ];
}

function assertAssessable(detail: ConditionDetailDto | null, section: VoucherSection | null): asserts detail is ConditionDetailDto {
  if (!detail) throw new DamageBillingError('NOT_FOUND', 'Condition not found');
  if (detail.role !== 'CHECK_IN' || detail.sectionKey !== CLOSE_SECTION_KEY || !section) {
    throw new DamageBillingError('NOT_ASSESSABLE', 'Only a Close Rental check-in can be assessed');
  }
  if (!detail.lockedAt) throw new DamageBillingError('NOT_ASSESSABLE', 'The customer has not signed this check-in yet');
}

/** Load and map the engine inputs for a condition; NOT_FOUND / NOT_ASSESSABLE otherwise. */
export async function loadAssessmentInputs(exec: Exec, conditionId: string): Promise<AssessmentInputs> {
  const detail = await readConditionDetail(exec, conditionId);
  const voucher = detail ? await readVoucher(exec, detail.voucherId) : null;
  const section = voucher ? closeSectionOf(voucher.type) : null;
  assertAssessable(detail, section);
  const formData = voucher?.data ?? {};
  const agreementNo = detail.agreementNo ?? trimmedOrNull(formData['open.agreementNo']);
  const [baselineRaw, fleetModel, customer] = await Promise.all([
    detail.baselineConditionId ? readConditionDetail(exec, detail.baselineConditionId) : Promise.resolve(null),
    readFleetModel(exec, detail.vehicleNumber),
    readCustomer(exec, agreementNo),
  ]);
  // Same baseline view as the vehicle checks drawer: resolved marks drop out.
  const baseline = baselineRaw ? { ...baselineRaw, marks: baselineRaw.marks.filter((m) => m.status !== 'RESOLVED') } : null;
  const compareDetail = compareWith(baseline, detail);
  const marks: AssessmentMark[] = detail.marks.filter((m) => m.status === 'NEW').map((m) => ({
    id: m.id, view: m.view, zoneLabel: m.zone ?? '', damageType: m.damageType, severity: m.severity,
    status: m.status, note: m.note, x: m.x, y: m.y,
  }));
  const model = fleetModel ?? trimmedOrNull(formData['close.makeModel']) ?? trimmedOrNull(formData['open.makeModel']);
  return {
    conditionId: detail.id,
    voucherId: detail.voucherId,
    voucherType: voucher!.type,
    vehicleNumber: detail.vehicleNumber,
    diagramType: detail.diagramType,
    capturedAt: detail.capturedAt,
    lockedAt: detail.lockedAt,
    baselineConditionId: detail.baselineConditionId,
    checkOutAt: baselineRaw?.capturedAt ?? null,
    readings: { out: baseline ? readingsOf(baseline) : null, in: readingsOf(detail) },
    marks,
    compare: {
      fuelShortfallEighths: compareDetail.fuelShortfallEighths,
      evDropPct: compareDetail.evDropPct,
      kmDriven: compareDetail.kmDriven,
      energy: detail.energy,
    },
    compareDetail,
    checklist: checklistFrom(section!, formData, detail.cleanliness, openSectionOf(voucher!.type)),
    vehicle: { ...priceTableForVehicle(model, detail.diagramType), model },
    agreementNo,
    customerCode: customer.code,
    customerName: customer.name ?? trimmedOrNull(formData['open.hirer']) ?? voucher?.company ?? null,
    photos: evidence(detail, new Set(marks.map((m) => m.id))),
  };
}
