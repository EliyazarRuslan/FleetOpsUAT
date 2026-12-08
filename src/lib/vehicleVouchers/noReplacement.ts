/**
 * An exchange form trimmed to its job — the stages left out are left out
 * everywhere: the phone, the signatures the voucher waits for, and the PDF.
 *  - no replacement vehicle (the job's replacement decision is None): the
 *    replacement stages (Form 2) go;
 *  - a return-only job (every visit is "Returning of Vehicle" —
 *    isReturnOnlyJob): the collection stages (customer car in, replacement
 *    out) go, the CCR only brings the vehicle back.
 * Pure, client-safe.
 */
import { EXCHANGE_COLLECTION_STAGE_KEYS } from '@/lib/jobMarking/jobVoucher';
import type { VehicleVoucherForm, VoucherSection, VoucherTemplate } from './types';

/** The job's replacement decision as stored (fc_detailing_jobs.replacement_decision). */
export function isNoReplacementDecision(decision: string | null | undefined): boolean {
  return (decision ?? '').trim().toUpperCase() === 'NONE';
}

type TrimFlags = Pick<VehicleVoucherForm, 'noReplacement' | 'returnOnly'>;

// One trimmed copy per template and trim, so callers that key effects on the template see a stable value.
const trimmed = new WeakMap<VoucherTemplate, Map<string, VoucherTemplate>>();

/**
 * The sections kept, in order. A dropped section that opens a group ("Form 1 ·
 * Customer vehicle") hands the heading to the next kept section of that form,
 * so the editor tabs and the PDF still head the form.
 */
function keptSections(sections: readonly VoucherSection[], drop: (s: VoucherSection) => boolean): VoucherSection[] {
  const out: VoucherSection[] = [];
  let heading: string | undefined;
  for (const section of sections) {
    if (drop(section)) {
      heading = section.group ?? heading;
      continue;
    }
    out.push(heading && !section.group ? { ...section, group: heading } : section);
    heading = undefined;
  }
  return out;
}

function trim(template: VoucherTemplate, noReplacement: boolean, returnOnly: boolean): VoucherTemplate {
  const key = `${noReplacement ? 'no-replacement' : ''}|${returnOnly ? 'return-only' : ''}`;
  const copies = trimmed.get(template) ?? new Map<string, VoucherTemplate>();
  trimmed.set(template, copies);
  const cached = copies.get(key);
  if (cached) return cached;
  const next = {
    ...template,
    sections: keptSections(
      template.sections,
      (s) =>
        (noReplacement && s.condition?.vehicle === 'REPLACEMENT') ||
        (returnOnly && EXCHANGE_COLLECTION_STAGE_KEYS.has(s.key)),
    ),
  };
  copies.set(key, next);
  return next;
}

/** The template this voucher is filled, signed and printed on. */
export function voucherTemplateOf(template: VoucherTemplate, form: TrimFlags | null | undefined): VoucherTemplate;
export function voucherTemplateOf(template: VoucherTemplate | null, form: TrimFlags | null | undefined): VoucherTemplate | null;
export function voucherTemplateOf(template: VoucherTemplate | null, form: TrimFlags | null | undefined): VoucherTemplate | null {
  if (!template || template.category !== 'EXCHANGE') return template;
  const noReplacement = form?.noReplacement === true;
  const returnOnly = form?.returnOnly === true;
  if (!noReplacement && !returnOnly) return template;
  return trim(template, noReplacement, returnOnly);
}
