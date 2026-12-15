import { todaySg, fmtSgTime } from '@/lib/sgTime';
import type { DetailingCard, MobileWorkshopPair } from '@/lib/mobile/types';
import { outsourcedDetail, type OutsourceType, type VehicleOutcomeCode } from '@/lib/recoveries/vehicleOutcome';
import { damageBillingEnabledInBrowserBundle } from '@/lib/damageBilling/flag';
import { isAnswered } from '@/lib/vehicleVouchers/stages';
import { lookupTemplate } from '@/lib/vehicleVouchers/catalog';
import { voucherFieldValueKey, withDamageBillingFields } from '@/lib/vehicleVouchers/registry';
import type {
  PrefillKey,
  VoucherFormData,
  VoucherSection,
  VoucherSignature,
  VoucherTemplate,
} from '@/lib/vehicleVouchers/types';

/**
 * The registry's `findVoucherTemplate` as the editor sees it (damage billing
 * fields per the browser flag). Null for a voucher saved on a removed form —
 * the screens show it as an old form instead of the editor. Resolves the
 * pre-open template whatever its flag says, so existing records keep rendering
 * (offering it is the picker's gate, not this lookup's).
 */
export function findVoucherTemplate(id: string): VoucherTemplate | null {
  const template = lookupTemplate(id);
  if (!template) return null;
  return damageBillingEnabledInBrowserBundle() ? withDamageBillingFields(template, true) : template;
}

/**
 * Value key for a selectDetail's inline blank — the field's own key with a
 * `.detail` suffix, derived from the registry's key builder so the UI can
 * never drift from what the API and PDF generator read.
 */
export function detailKeyOf(sectionKey: string, fieldKey: string): string {
  return `${voucherFieldValueKey(sectionKey, fieldKey)}.detail`;
}

/** A section can be stamped ("Now") when it has both a date and a time field. */
export function hasClockFields(section: { fields: readonly { kind: string }[] }): boolean {
  return section.fields.some((f) => f.kind === 'date') && section.fields.some((f) => f.kind === 'time');
}

/** Singapore wall-clock date and time now — the "Now" button and the date/time prefills share it. */
export function clockNow(now: Date = new Date()): { date: string; time: string } {
  return { date: todaySg(now), time: fmtSgTime(now) };
}

/**
 * A stage's BLANK date and time fields filled with the Singapore wall clock at
 * `now`. A value already there (typed, or stamped earlier) is never touched.
 */
export function clockPatch(section: VoucherSection, data: VoucherFormData, now: Date): Record<string, string> {
  const stamp = clockNow(now);
  const patch: Record<string, string> = {};
  for (const field of section.fields) {
    const value = field.kind === 'date' ? stamp.date : field.kind === 'time' ? stamp.time : null;
    const key = voucherFieldValueKey(section.key, field.key);
    if (value !== null && !isAnswered(data[key])) patch[key] = value;
  }
  return patch;
}

/** The stage a new voucher starts on: a rental's Open. An exchange has none (any stage first). */
function firstStage(template: VoucherTemplate): VoucherSection | undefined {
  return template.legs === 'sequential' ? template.sections.find((s) => s.signatures.length > 0) : undefined;
}

/** The SRT's vehicle outcome pick, for the Service Breakdown Form's action fields. */
export interface PrefillOutcome {
  code: VehicleOutcomeCode;
  outsourceType: OutsourceType | null;
  vendor: string | null;
}

/** The caller's own visit, else the job's first — whose dispatch / Start times the form reads. */
function visitOf(card: DetailingCard | null): MobileWorkshopPair | undefined {
  const pairs = card?.workshopPairs ?? [];
  return pairs.find((p) => p.mine) ?? pairs[0];
}

/** Singapore date and time of a stored instant; blanks for a missing or unreadable one. */
function sgClockOf(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: '', time: '' };
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? { date: '', time: '' } : clockNow(at);
}

/** "Fixed on site" / "Others" + "Outsourced · Towing · ABC" — blank without an outcome. */
function actionOf(outcome: PrefillOutcome | undefined): { taken: string; details: string } {
  if (outcome?.code === 'RETURNED') return { taken: 'Fixed on site', details: '' };
  if (outcome?.code !== 'OUTSOURCED') return { taken: '', details: '' };
  const what = outsourcedDetail(outcome.outsourceType, outcome.vendor);
  return { taken: 'Others', details: what ? `Outsourced · ${what}` : 'Outsourced' };
}

/**
 * The job-card values a voucher can auto-populate from. `card` is null for a
 * manual voucher — date/time and the signed-in CCR still fill in.
 */
export function prefillValues(
  card: DetailingCard | null,
  ccrName: string,
  now: Date = new Date(),
  outcome?: PrefillOutcome,
): Record<PrefillKey, string> {
  const visit = visitOf(card);
  const dispatched = sgClockOf(visit?.dispatchedAt);
  const replacementOut = card?.replacementDecision !== 'NONE';
  const action = actionOf(outcome);
  return {
    company: card?.company ?? '',
    vehicleNumber: card?.vehicleNumber ?? '',
    vehicleModel: card?.vehicleModel ?? '',
    // The hirer is the customer renting the vehicle; the named user only when the job has no customer.
    hirerName: card?.company || card?.userName || '',
    // The person using the vehicle day to day, as named on the job.
    userName: card?.userName ?? '',
    contactNumber: card?.contactNumber ?? '',
    address: card?.addressOfDetail ?? '',
    agreementNo: card?.agreementNo ?? '',
    jobCard: card?.detailNo ?? card?.jobRef ?? '',
    ccrName,
    dateToday: clockNow(now).date,
    timeNow: clockNow(now).time,
    dispatchDate: dispatched.date,
    dispatchTime: dispatched.time,
    arrivedTime: sgClockOf(visit?.startedAt).time,
    currentMileage: card?.currentMileage != null ? String(card.currentMileage) : '',
    replacementVehicle: replacementOut ? card?.replacementVehicle ?? '' : '',
    replacementModel: replacementOut ? card?.replacementVehicleModel ?? '' : '',
    actionTaken: action.taken,
    actionDetails: action.details,
  };
}

/**
 * Walk the template and seed every field that declares a prefill source.
 * Fields without a prefill are left absent so the renderer shows them empty.
 * A rental's Open stage — active from the start — also gets today's date and
 * time; a later stage never does at creation (see stageAutofill.ts).
 */
export function buildInitialFormData(
  template: VoucherTemplate,
  card: DetailingCard | null,
  ccrName: string,
  now: Date = new Date(),
  outcome?: PrefillOutcome,
): VoucherFormData {
  const values = prefillValues(card, ccrName, now, outcome);
  const replacementValues: Record<PrefillKey, string> = {
    ...values,
    // The job card's agreement belongs only to the customer's car.
    agreementNo: '',
    vehicleNumber: card?.replacementVehicle ?? '',
    vehicleModel: card?.replacementVehicleModel ?? '',
  };
  const data: VoucherFormData = {};
  for (const section of template.sections) {
    // A section about the replacement (SWOP Form 2) takes the loan vehicle's
    // plate/model, never the customer vehicle's.
    const source = section.condition?.vehicle === 'REPLACEMENT' ? replacementValues : values;
    for (const field of section.fields) {
      if (!field.prefill) continue;
      const value = source[field.prefill];
      if (value) data[voucherFieldValueKey(section.key, field.key)] = value;
    }
  }
  const first = firstStage(template);
  return first ? { ...data, ...clockPatch(first, data, now) } : data;
}

// Breakdown has two signers. The first freezes the number before the section locks.
export function agreementReadOnly(section: VoucherSection): VoucherSection {
  if (!section.fields.some(field => field.prefill === 'agreementNo')) return section;
  return {
    ...section,
    fields: section.fields.map(field => field.prefill === 'agreementNo' ? { ...field, readOnly: true } : field),
  };
}

export interface SectionProgress {
  filled: number;
  total: number;
  complete: boolean;
}

/**
 * Per-section fill ratio driving the progress dots. Counts required fields
 * only — the same answers the stage gate holds the signature for.
 */
export function sectionProgress(section: VoucherSection, data: VoucherFormData): SectionProgress {
  const required = section.fields.filter((f) => f.required);
  const total = required.length;
  let filled = 0;
  for (const field of required) {
    if (isAnswered(data[voucherFieldValueKey(section.key, field.key)])) filled += 1;
  }
  return { filled, total, complete: total > 0 && filled === total };
}

/** Signature slots across the whole template, tagged with their section. */
export function templateSignatureSlots(template: VoucherTemplate) {
  return template.sections.flatMap((section) =>
    section.signatures.map((slot) => ({
      slot,
      sectionKey: section.key,
      sectionTitle: section.title,
    })),
  );
}

/**
 * Signature slots the form should RENDER right now. A `sequential` template
 * (rental) carries a Hirer + CCR pair in BOTH its Open and Close sections; the
 * two stages are signed on different visits, so showing all of them at once
 * reads as a duplicate. Stage them: show the first section whose slots aren't
 * all signed, plus any already-signed slots as the record. An `independent`
 * template (exchange) can be signed in any order, so it renders every slot.
 */
export function visibleSignatureSlots(
  template: VoucherTemplate,
  signatures: VoucherSignature[],
): ReturnType<typeof templateSignatureSlots> {
  const all = templateSignatureSlots(template);
  if (template.legs === 'independent') return all;

  const signed = new Set(signatures.map((s) => s.slotKey));
  const activeSection = template.sections.find(
    (section) =>
      section.signatures.length > 0 &&
      section.signatures.some((slot) => !signed.has(slot.key)),
  );
  if (!activeSection) return all; // every leg signed — full record view

  return all.filter(
    (entry) => entry.sectionKey === activeSection.key || signed.has(entry.slot.key),
  );
}
