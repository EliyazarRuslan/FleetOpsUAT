import type {
  VehicleVoucherForm,
  VoucherFormData,
  VoucherSection,
  VoucherSignature,
  VoucherTemplate,
} from '@/lib/vehicleVouchers/types';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import { sectionProgress } from './formHelpers';

/**
 * Where a section stands in the voucher's life:
 *  - `active`   the leg being filled on THIS visit (rental Open, then Close)
 *  - `upcoming` the leg for a later visit — shown folded so the two mirrored
 *               checklists never read as a duplicate
 *  - `done`     every signature slot on it is signed
 *  - `plain`    non-rental sections, all filled on one visit
 */
export type SectionStage = 'active' | 'upcoming' | 'done' | 'plain';

/** The rental leg currently being worked: the first section with an unsigned slot. */
export function activeSectionKey(template: VoucherTemplate, signatures: VoucherSignature[]): string | null {
  if (template.category !== 'RENTAL') return null;
  const signed = new Set(signatures.map((s) => s.slotKey));
  const active = template.sections.find(
    (section) => section.signatures.length > 0 && section.signatures.some((slot) => !signed.has(slot.key)),
  );
  return active?.key ?? null;
}

export function sectionStage(
  section: VoucherSection,
  template: VoucherTemplate,
  signatures: VoucherSignature[],
): SectionStage {
  if (template.category !== 'RENTAL') return 'plain';
  const signed = new Set(signatures.map((s) => s.slotKey));
  if (section.signatures.length > 0 && section.signatures.every((slot) => signed.has(slot.key))) return 'done';
  const active = activeSectionKey(template, signatures);
  if (active === null || active === section.key) return 'active';
  return 'upcoming';
}

/** DOM id of a section's card — the header rail scrolls to it. */
export function sectionAnchorId(sectionKey: string): string {
  return `voucher-section-${sectionKey}`;
}

export interface HeaderFact { label: string; value: string }

/** Prefill-backed fields, in the order a CCR scans the paper: who, which vehicle, which job. */
const FACT_ORDER = ['company', 'hirerName', 'agreementNo', 'jobCard', 'contactNumber'] as const;
const FACT_LABEL: Record<(typeof FACT_ORDER)[number], string> = {
  company: 'Company',
  hirerName: 'Hirer',
  agreementNo: 'Agreement',
  jobCard: 'Job card',
  contactNumber: 'Contact',
};

/**
 * The identity facts for the masthead — read from the voucher's own fields
 * (so what the CCR typed wins) and shown even while blank, so a missing
 * agreement number is visible before they start the checklist.
 */
export function headerFacts(template: VoucherTemplate, data: VoucherFormData): HeaderFact[] {
  const facts: HeaderFact[] = [];
  for (const prefill of FACT_ORDER) {
    for (const section of template.sections) {
      const field = section.fields.find((f) => f.prefill === prefill);
      if (!field) continue;
      const raw = data[voucherFieldValueKey(section.key, field.key)];
      facts.push({ label: FACT_LABEL[prefill], value: raw == null || raw === '' ? '' : String(raw) });
      break;
    }
  }
  return facts;
}

/** Whole-voucher completion across every section. */
export function templateProgress(template: VoucherTemplate, data: VoucherFormData) {
  let filled = 0;
  let total = 0;
  for (const section of template.sections) {
    const p = sectionProgress(section, data);
    filled += p.filled;
    total += p.total;
  }
  return { filled, total, pct: total === 0 ? 0 : Math.round((filled / total) * 100) };
}

/**
 * The "nothing wrong" answer of a tick field, or null when the scale is not
 * one of the paper vouchers' condition columns. `OK` and `Good` are
 * unambiguous; `Yes` only counts on the accessory-presence scale
 * (NA / Yes / Missing) — a bare Yes/No question is left alone.
 */
export function okAnswer(options: readonly string[] | undefined): string | null {
  if (!options) return null;
  if (options.includes('OK')) return 'OK';
  if (options.includes('Good')) return 'Good';
  if (options.includes('Yes') && options.includes('Missing')) return 'Yes';
  return null;
}

/**
 * The patch "All OK" applies to a section: every BLANK select field whose
 * options carry an OK-style answer gets that answer. Filled fields are never
 * touched. Null when fewer than three fields qualify — a bulk action on a
 * couple of fields is just noise.
 */
export function allOkPatch(section: VoucherSection, data: VoucherFormData): Record<string, string> | null {
  const patch: Record<string, string> = {};
  let eligible = 0;
  for (const field of section.fields) {
    if (field.kind !== 'select' && field.kind !== 'selectDetail') continue;
    const ok = okAnswer(field.options);
    if (!ok) continue;
    eligible += 1;
    const key = voucherFieldValueKey(section.key, field.key);
    const current = data[key];
    if (current == null || current === '') patch[key] = ok;
  }
  return eligible >= 3 ? patch : null;
}

/** Display plate: the voucher's vehicle, else the first vehicle-number field typed. */
export function plateOf(form: VehicleVoucherForm, template: VoucherTemplate, data: VoucherFormData): string {
  if (form.vehicleNumber) return form.vehicleNumber;
  for (const section of template.sections) {
    const field = section.fields.find((f) => f.prefill === 'vehicleNumber');
    if (!field) continue;
    const raw = data[voucherFieldValueKey(section.key, field.key)];
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
  }
  return '';
}
