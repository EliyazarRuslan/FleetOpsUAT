// Close-voucher warning lights (spec 2026-10-26 §4). Pure, client-safe.
import { voucherFieldValueKey, WARNING_LIGHTS_FIELD_KEY, WARNING_LIGHTS_ON } from '@/lib/vehicleVouchers/registry';
import type { VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';

/** True when the section asks about warning lights, the answer is ON and the "which lights" note is blank. */
export function warningLightsNoteMissing(template: VoucherTemplate, sectionKey: string, data: VoucherFormData): boolean {
  const section = template.sections.find((s) => s.key === sectionKey);
  if (!section?.fields.some((f) => f.key === WARNING_LIGHTS_FIELD_KEY)) return false;
  const key = voucherFieldValueKey(sectionKey, WARNING_LIGHTS_FIELD_KEY);
  if (data[key] !== WARNING_LIGHTS_ON) return false;
  const note = data[`${key}.detail`];
  return typeof note !== 'string' || note.trim() === '';
}
