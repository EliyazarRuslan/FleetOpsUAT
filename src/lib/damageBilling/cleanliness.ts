// Voucher cleanliness answer → condition `cleanliness` (spec 2026-10-26 §4).
// Pure, client-safe. The rental vouchers ask "Clean" Yes / No
// (Yes = clean); the condition row stores CLEAN / DIRTY so the damage
// assessment reads a self-contained condition record.
import type { VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';

export type ConditionCleanliness = 'CLEAN' | 'DIRTY';

const FIELD_KEY = 'cleanliness';
const ANSWER: Readonly<Record<string, ConditionCleanliness>> = { YES: 'CLEAN', NO: 'DIRTY' };

/** CLEAN / DIRTY for the section's Yes / No answer; null when unanswered (or anything else). */
export function conditionCleanlinessFrom(formData: VoucherFormData, sectionKey: string): ConditionCleanliness | null {
  const v = formData[`${sectionKey}.${FIELD_KEY}`];
  return typeof v === 'string' ? ANSWER[v.trim().toUpperCase()] ?? null : null;
}

const hasYesNo = (options: readonly string[] | undefined): boolean =>
  Boolean(options?.some((o) => o.toLowerCase() === 'yes') && options.some((o) => o.toLowerCase() === 'no'));

/** Sections that capture a condition AND ask the Yes / No cleanliness question. */
export function cleanlinessSections(template: VoucherTemplate): string[] {
  return template.sections
    .filter((s) => s.condition && s.fields.some((f) => f.key === FIELD_KEY && hasYesNo(f.options)))
    .map((s) => s.key);
}
