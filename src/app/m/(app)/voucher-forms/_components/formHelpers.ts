import { todaySg, fmtSgTime } from '@/lib/sgTime';
import type { DetailingCard } from '@/lib/mobile/types';
import { damageBillingEnabledInBrowserBundle } from '@/lib/damageBilling/flag';
import { lookupTemplate } from '@/lib/vehicleVouchers/catalog';
import { voucherFieldValueKey, withDamageBillingFields } from '@/lib/vehicleVouchers/registry';
import type {
  PrefillKey,
  VoucherFormData,
  VoucherSection,
  VoucherSignature,
  VoucherTemplate,
  VoucherTypeId,
} from '@/lib/vehicleVouchers/types';

/**
 * Template lookup that reports a miss instead of throwing, unlike the
 * registry's `getVoucherTemplate`. A voucher row whose type this build doesn't
 * know must degrade to a message, not take the whole list down with it.
 * Resolves the pre-open template whatever its flag says, so existing records
 * keep rendering (offering it is the picker's gate, not this lookup's).
 */
export function findVoucherTemplate(id: VoucherTypeId): VoucherTemplate | null {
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

/**
 * The job-card values a voucher can auto-populate from. `card` is null for a
 * manual voucher — date/time and the signed-in CCR still fill in.
 */
export function prefillValues(
  card: DetailingCard | null,
  ccrName: string,
): Record<PrefillKey, string> {
  return {
    company: card?.company ?? '',
    vehicleNumber: card?.vehicleNumber ?? '',
    vehicleModel: card?.vehicleModel ?? '',
    hirerName: card?.userName ?? '',
    contactNumber: card?.contactNumber ?? '',
    address: card?.addressOfDetail ?? '',
    // Not carried on the job card — the CCR reads it off the agreement.
    agreementNo: '',
    jobCard: card?.detailNo ?? card?.jobRef ?? '',
    ccrName,
    dateToday: todaySg(),
    timeNow: fmtSgTime(new Date()),
  };
}

/**
 * Walk the template and seed every field that declares a prefill source.
 * Fields without a prefill are left absent so the renderer shows them empty.
 */
export function buildInitialFormData(
  template: VoucherTemplate,
  card: DetailingCard | null,
  ccrName: string,
): VoucherFormData {
  const values = prefillValues(card, ccrName);
  const replacementValues: Record<PrefillKey, string> = {
    ...values,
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
  return data;
}

/** True when a value counts as filled for progress purposes. */
function isFilled(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (typeof value === 'boolean') return value;
  return true;
}

export interface SectionProgress {
  filled: number;
  total: number;
  complete: boolean;
}

/**
 * Per-section fill ratio driving the progress dots. Counts every field, not
 * just required ones — the CCR's sense of "how much is left" is about the
 * whole page, and templates mark almost nothing as required.
 */
export function sectionProgress(section: VoucherSection, data: VoucherFormData): SectionProgress {
  const total = section.fields.length;
  let filled = 0;
  for (const field of section.fields) {
    if (isFilled(data[voucherFieldValueKey(section.key, field.key)])) filled += 1;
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
      acknowledgement: section.acknowledgement,
    })),
  );
}

/**
 * Signature slots the form should RENDER right now. RENTAL vouchers carry a
 * Hirer + CCR pair in BOTH their Open and Close sections; the two legs are
 * signed on different visits, so showing all four at once reads as a
 * duplicate. Stage them: show the first section whose slots aren't all signed
 * (open leg first; once it signs, the close pair surfaces on the next visit),
 * plus any already-signed slots as the record. Other categories render every
 * slot — their multi-slot sections (e.g. SWOP's two vehicles) sign together.
 */
export function visibleSignatureSlots(
  template: VoucherTemplate,
  signatures: VoucherSignature[],
): ReturnType<typeof templateSignatureSlots> {
  const all = templateSignatureSlots(template);
  if (template.category !== 'RENTAL') return all;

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
