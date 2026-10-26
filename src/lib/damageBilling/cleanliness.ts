// Voucher cleanliness answer → condition `cleanliness` (spec 2026-10-26 §4).
// Pure, client-safe. The rental / LT vouchers ask "Cleanliness" YES / NO
// (YES = clean); the condition row stores CLEAN / DIRTY so the damage
// assessment reads a self-contained condition record.
import type { VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';

export type ConditionCleanliness = 'CLEAN' | 'DIRTY';

const FIELD_KEY = 'cleanliness';
const ANSWER: Readonly<Record<string, ConditionCleanliness>> = { YES: 'CLEAN', NO: 'DIRTY' };

/** CLEAN / DIRTY for the section's YES / NO answer; null when unanswered (or anything else). */
export function conditionCleanlinessFrom(formData: VoucherFormData, sectionKey: string): ConditionCleanliness | null {
  const v = formData[`${sectionKey}.${FIELD_KEY}`];
  return typeof v === 'string' ? ANSWER[v.trim().toUpperCase()] ?? null : null;
}

/** Sections that capture a condition AND ask the YES / NO cleanliness question. */
export function cleanlinessSections(template: VoucherTemplate): string[] {
  return template.sections
    .filter((s) => s.condition && s.fields.some((f) => f.key === FIELD_KEY && f.options?.includes('YES') && f.options.includes('NO')))
    .map((s) => s.key);
}
