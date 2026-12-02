import type {
  VehicleVoucherForm,
  VoucherField,
  VoucherFormData,
  VoucherSection,
  VoucherSignature,
  VoucherTemplate,
} from '@/lib/vehicleVouchers/types';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import { sectionProgress } from './formHelpers';

/**
 * Where a section stands in the voucher's life:
 *  - `active`   a stage that can be signed on THIS visit
 *  - `upcoming` a sequential stage for a later visit — shown folded so the two
 *               mirrored checklists never read as a duplicate
 *  - `done`     every signature slot on it is signed
 *  - `plain`    a section with no signature slots (details)
 */
export type SectionStage = 'active' | 'upcoming' | 'done' | 'plain';

/**
 * The stage currently being worked on a `sequential` template: the first
 * section with an unsigned slot. Always null for `independent` templates,
 * where every stage is open at once.
 */
export function activeSectionKey(template: VoucherTemplate, signatures: VoucherSignature[]): string | null {
  if (template.legs !== 'sequential') return null;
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
  if (section.signatures.length === 0) return 'plain';
  const signed = new Set(signatures.map((s) => s.slotKey));
  if (section.signatures.every((slot) => signed.has(slot.key))) return 'done';
  if (template.legs === 'independent') return 'active';
  return activeSectionKey(template, signatures) === section.key ? 'active' : 'upcoming';
}

/** How a stage is named to the user — shared with the server's sign / issue messages. */
export { stageLabel } from '@/lib/vehicleVouchers/stages';

/**
 * Where each stage's signatures sit on screen, as stage section key → the
 * section they follow: the stage's own section, or the last unsigned section
 * after it (the pre-open check signs once, under its whole checklist).
 */
export function signatureAnchors(template: VoucherTemplate): Map<string, string> {
  const anchors = new Map<string, string>();
  let stage: string | null = null;
  for (const section of template.sections) {
    if (section.signatures.length > 0) stage = section.key;
    if (stage) anchors.set(stage, section.key);
  }
  return anchors;
}

const SECTION_ANCHOR_PREFIX = 'voucher-section-';

/** DOM id of a section's card — the header rail scrolls to it. */
export function sectionAnchorId(sectionKey: string): string {
  return `${SECTION_ANCHOR_PREFIX}${sectionKey}`;
}

/** The section a URL hash names (`#voucher-section-<key>`, as the job page links), else null. */
export function sectionKeyOfHash(hash: string): string | null {
  const prefix = `#${SECTION_ANCHOR_PREFIX}`;
  if (!hash.startsWith(prefix) || hash.length <= prefix.length) return null;
  try {
    return decodeURIComponent(hash.slice(prefix.length));
  } catch {
    // A malformed hash (e.g. a lone "%") is not a section — never throw during render.
    return null;
  }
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

/** The answer "All OK" fills for a row, or null when the CCR must choose it. */
export function okAnswer(field: VoucherField): string | null {
  return field.ok ?? null;
}

/**
 * The patch "All OK" applies to a section: every BLANK select row that has an
 * `ok` answer gets it. Filled rows are never touched. Null when fewer than
 * three rows qualify — a bulk action on a couple of rows is just noise.
 */
export function allOkPatch(section: VoucherSection, data: VoucherFormData): Record<string, string> | null {
  const patch: Record<string, string> = {};
  let eligible = 0;
  for (const field of section.fields) {
    if (field.kind !== 'select' && field.kind !== 'selectDetail') continue;
    const ok = okAnswer(field);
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
