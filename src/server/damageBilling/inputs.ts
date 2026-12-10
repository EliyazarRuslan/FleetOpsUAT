// Everything the pricing engine needs for one close-rental CHECK_IN condition
// (spec 2026-10-26 §6, §7). Reads only — the condition must already be locked
// (customer signed), so the source data no longer moves.
//
// Sources: the condition + marks + photos and its baseline (vehicle condition
// readers, compareWith for fuel / EV / km), the Close voucher's form_data
// (cleanliness, missing keys / accessories — present on the Open leg AND
// missing on the Close leg — and warning lights; present/missing read from the
// template registry), fc_fleet_listing.model → price table, and the agreement →
// customer code + name. The Open leg's answers are the same voucher's `open.*`
// on an old two-section voucher; a one-leg Close takes them from the Open
// voucher it links to (`details.openVoucherNo`) — no link, no Open answers.
import { sql } from '@/lib/db';
import { priceTableForVehicle, type VehiclePriceTableGuess } from '@/lib/damageBilling/brands';
import { conditionCleanlinessFrom } from '@/lib/damageBilling/cleanliness';
import type { EngineChecklist, EngineCompare, EngineMark } from '@/lib/damageBilling/engine';
import { MISSING_ITEM_RATE_CODES } from '@/lib/damageBilling/engineTypes';
import {
  findVoucherTemplate, VOUCHER_TEMPLATES, voucherFieldValueKey, WARNING_LIGHTS_FIELD_KEY, WARNING_LIGHTS_ON, withDamageBillingFields,
} from '@/lib/vehicleVouchers/registry';
import { OPEN_VOUCHER_FORM_KEY, rentalLegOf } from '@/lib/vehicleVouchers/rentalLegs';
import { voucherIdFromNo, type VoucherField, type VoucherFormData, type VoucherSection, type VoucherTemplate } from '@/lib/vehicleVouchers/types';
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
const DETAILS_SECTION_KEY = 'details';
/** The one item answered as a key count (Qty 1 / Qty 2 / Missing). */
export const KEY_COUNT_ITEM = 'remoteKeySet';

const RENTAL_TEMPLATES = VOUCHER_TEMPLATES.filter((t) => t.category === 'RENTAL');
export const RENTAL_VOUCHER_TYPES: readonly string[] = RENTAL_TEMPLATES.map((t) => t.id);

/** Voucher item keys the engine prices when missing (remoteKeySet, spareTyre, …). */
export const MISSING_ITEM_KEYS: readonly string[] = Object.keys(MISSING_ITEM_RATE_CODES);

type AnswerField = Pick<VoucherField, 'options' | 'flagged'>;

const norm = (value: unknown): string | null => (typeof value === 'string' ? value.trim().toLowerCase() : null);

/** The answer is one of the row's flagged (problem) choices, e.g. spareTyre "No", remoteKeySet "Missing". */
export function isMissingAnswer(field: AnswerField | undefined, value: unknown): boolean {
  const v = norm(value);
  return v !== null && Boolean(field?.flagged?.some((f) => f.toLowerCase() === v));
}

/** The answer is a listed choice that is not flagged (e.g. spareTyre "Yes", remoteKeySet "Qty 1" / "Qty 2"). */
export function isPresentAnswer(field: AnswerField | undefined, value: unknown): boolean {
  const v = norm(value);
  return v !== null && Boolean(field?.options?.some((o) => o.toLowerCase() === v))
    && !isMissingAnswer(field, value);
}

const KEY_QTY = /^Qty (\d+)$/i;

/** How many keys fewer were returned: both answers "Qty N" -> max(0, open - close); anything else 0. */
export function keyCountDropped(openValue: unknown, closeValue: unknown): number {
  const open = typeof openValue === 'string' ? KEY_QTY.exec(openValue.trim()) : null;
  const close = typeof closeValue === 'string' ? KEY_QTY.exec(closeValue.trim()) : null;
  return open && close ? Math.max(0, Number(open[1]) - Number(close[1])) : 0;
}

/** The rental hirer / agreement / make-model header, kept in the `details` section. */
export function headerValue(formData: VoucherFormData, key: 'agreementNo' | 'hirer' | 'makeModel'): string | null {
  return trimmedOrNull(formData[voucherFieldValueKey(DETAILS_SECTION_KEY, key)]);
}

const itemField = (t: VoucherTemplate, sectionKey: string, key: string): VoucherField | undefined =>
  t.sections.find((s) => s.key === sectionKey)?.fields.find((f) => f.key === key);

/** Every "missing" (flagged) answer any rental Close leg uses, per item key (feeds the list query). */
export const MISSING_ANSWERS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  MISSING_ITEM_KEYS.map((key) => {
    const answers = new Set<string>();
    for (const t of RENTAL_TEMPLATES) itemField(t, CLOSE_SECTION_KEY, key)?.flagged?.forEach((a) => answers.add(a));
    return [key, [...answers]];
  }),
);

/** Every Open-leg "present" answer (listed and not flagged) per item key (feeds the list query, D3). */
export const PRESENT_ANSWERS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  MISSING_ITEM_KEYS.map((key) => {
    const answers = new Set<string>();
    for (const t of RENTAL_TEMPLATES) {
      const field = itemField(t, OPEN_SECTION_KEY, key);
      const flagged = new Set(field?.flagged);
      field?.options?.filter((o) => !flagged.has(o)).forEach((o) => answers.add(o));
    }
    return [key, [...answers]];
  }),
);

/** Open -> Close "Qty a" -> "Qty b" pairs (a > b) the Close leg of the key-count item offers (feeds the list query). */
export const KEY_COUNT_DROPS: readonly (readonly [string, string])[] = (() => {
  const pairs = new Map<string, readonly [string, string]>();
  for (const t of RENTAL_TEMPLATES) {
    const options = itemField(t, CLOSE_SECTION_KEY, KEY_COUNT_ITEM)?.options ?? [];
    for (const o of options) for (const c of options) {
      if (keyCountDropped(o, c) > 0) pairs.set(`${o}|${c}`, [o, c]);
    }
  }
  return [...pairs.values()];
})();

/** A rental voucher's leg; null for an exchange or a voucher saved on a removed form (not assessable). */
function sectionOf(voucherType: string, key: string): VoucherSection | null {
  const t = findVoucherTemplate(voucherType);
  if (!t || t.category !== 'RENTAL') return null;
  return withDamageBillingFields(t, true).sections.find((s) => s.key === key) ?? null;
}

export const closeSectionOf = (voucherType: string): VoucherSection | null => sectionOf(voucherType, CLOSE_SECTION_KEY);
export const openSectionOf = (voucherType: string): VoucherSection | null => sectionOf(voucherType, OPEN_SECTION_KEY);

/**
 * Cleanliness / missing items / warning lights from the voucher answers. A key
 * or accessory is billed as missing only when the Open leg recorded it present
 * AND the Close leg records it missing (user decision D3) — an Open answer that
 * is absent or unknown never bills (the customer may never have had it).
 */
export function checklistFrom(
  section: VoucherSection, data: VoucherFormData, conditionCleanliness: string | null, openSection: VoucherSection | null,
  /** Where the Open answers live: this voucher (two-section, the default) or the Open a one-leg Close follows. */
  openData: VoucherFormData = data,
): EngineChecklist {
  const missingItems = MISSING_ITEM_KEYS.filter((key) => {
    const field = section.fields.find((f) => f.key === key);
    const openField = openSection?.fields.find((f) => f.key === key);
    if (field === undefined || openField === undefined) return false;
    const openValue = openData[voucherFieldValueKey(openSection!.key, key)];
    const closeValue = data[voucherFieldValueKey(section.key, key)];
    if (isPresentAnswer(openField, openValue) && isMissingAnswer(field, closeValue)) return true;
    // Keys are counted: Qty 2 at open and Qty 1 at close is a missing key (one line per item).
    return key === KEY_COUNT_ITEM && keyCountDropped(openValue, closeValue) > 0;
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
    'SELECT id, voucher_type, status, company, form_data FROM fc_vehicle_voucher_forms WHERE id = @id',
  ))[0];
  return r ? {
    type: String(r.voucher_type ?? ''), status: String(r.status ?? ''), company: trimmedOrNull(r.company), data: parseFormData(r.form_data),
  } : null;
}

/** A linked Open in one of these states supplies Open answers; a VOID one is no Open (D3). */
export const LIVE_VOUCHER_STATUSES: readonly string[] = ['DRAFT', 'SIGNED'];

interface OpenAnswers { section: VoucherSection | null; data: VoucherFormData }

/**
 * The Open leg's section + answers for a Close voucher: its own `open` section
 * on a two-section voucher; for a one-leg Close, the linked Open voucher's
 * (a one-leg Open or an old two-section voucher — both answer under `open.*`).
 * No link, "No open voucher on record", an unreadable number, a missing row, a
 * voided voucher or one without an Open leg → no Open answers (D3: never bills).
 */
async function openAnswersFor(exec: Exec, voucher: { type: string; data: VoucherFormData }): Promise<OpenAnswers> {
  if (rentalLegOf(voucher.type) !== 'close') return { section: openSectionOf(voucher.type), data: voucher.data };
  const linkedId = voucherIdFromNo(voucher.data[OPEN_VOUCHER_FORM_KEY]);
  const read = linkedId === null ? null : await readVoucher(exec, linkedId);
  const linked = read && LIVE_VOUCHER_STATUSES.includes(read.status) ? read : null;
  const section = linked ? openSectionOf(linked.type) : null;
  return section && linked ? { section, data: linked.data } : { section: null, data: {} };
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
  const agreementNo = detail.agreementNo ?? headerValue(formData, 'agreementNo');
  const [baselineRaw, fleetModel, customer, openAnswers] = await Promise.all([
    detail.baselineConditionId ? readConditionDetail(exec, detail.baselineConditionId) : Promise.resolve(null),
    readFleetModel(exec, detail.vehicleNumber),
    readCustomer(exec, agreementNo),
    openAnswersFor(exec, voucher!),
  ]);
  // Same baseline view as the vehicle checks drawer: resolved marks drop out.
  const baseline = baselineRaw ? { ...baselineRaw, marks: baselineRaw.marks.filter((m) => m.status !== 'RESOLVED') } : null;
  const compareDetail = compareWith(baseline, detail);
  const marks: AssessmentMark[] = detail.marks.filter((m) => m.status === 'NEW').map((m) => ({
    id: m.id, view: m.view, zoneLabel: m.zone ?? '', damageType: m.damageType, severity: m.severity,
    status: m.status, note: m.note, x: m.x, y: m.y,
  }));
  const model = fleetModel ?? headerValue(formData, 'makeModel');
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
      hasBaseline: baseline !== null,
      evGivenPct: baseline?.energy === 'EV' ? baseline.batteryPct : null,
      evReturnedPct: detail.energy === 'EV' ? detail.batteryPct : null,
      kmDriven: compareDetail.kmDriven,
      energy: detail.energy,
    },
    compareDetail,
    checklist: checklistFrom(section!, formData, detail.cleanliness, openAnswers.section, openAnswers.data),
    vehicle: { ...priceTableForVehicle(model, detail.diagramType), model },
    agreementNo,
    customerCode: customer.code,
    customerName: customer.name ?? headerValue(formData, 'hirer') ?? voucher?.company ?? null,
    photos: evidence(detail, new Set(marks.map((m) => m.id))),
  };
}
