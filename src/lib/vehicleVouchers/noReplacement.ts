/**
 * An exchange form whose job takes no replacement vehicle (the job's
 * replacement decision is None) leaves its replacement stages out everywhere:
 * the phone, the signatures it waits for, and the PDF. Pure, client-safe.
 */
import type { VehicleVoucherForm, VoucherTemplate } from './types';

/** The job's replacement decision as stored (fc_detailing_jobs.replacement_decision). */
export function isNoReplacementDecision(decision: string | null | undefined): boolean {
  return (decision ?? '').trim().toUpperCase() === 'NONE';
}

// One trimmed copy per template, so callers that key effects on the template see a stable value.
const trimmed = new WeakMap<VoucherTemplate, VoucherTemplate>();

function withoutReplacement(template: VoucherTemplate): VoucherTemplate {
  const cached = trimmed.get(template);
  if (cached) return cached;
  const next = { ...template, sections: template.sections.filter((s) => s.condition?.vehicle !== 'REPLACEMENT') };
  trimmed.set(template, next);
  return next;
}

/** The template this voucher is filled, signed and printed on. */
export function voucherTemplateOf(
  template: VoucherTemplate,
  form: Pick<VehicleVoucherForm, 'noReplacement'> | null | undefined,
): VoucherTemplate;
export function voucherTemplateOf(
  template: VoucherTemplate | null,
  form: Pick<VehicleVoucherForm, 'noReplacement'> | null | undefined,
): VoucherTemplate | null;
export function voucherTemplateOf(
  template: VoucherTemplate | null,
  form: Pick<VehicleVoucherForm, 'noReplacement'> | null | undefined,
): VoucherTemplate | null {
  if (!template || !form?.noReplacement || template.category !== 'EXCHANGE') return template;
  return withoutReplacement(template);
}
