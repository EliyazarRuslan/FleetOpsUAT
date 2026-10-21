// Vehicle condition store (spec 2026-10-21 §5–§7, plan Task 1.5).
// Read side: store.read.ts · writes + lockSection: store.write.ts ·
// photo linking: store.photos.ts · DTOs + plate rule: rows.ts · errors: errors.ts ·
// audit: audit.ts · tx + busy mapping: txn.ts.
import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';

export { ConditionError, type ConditionErrorCode, type ConditionErrorStatus } from './errors';
export type { ConditionDetailDto, ConditionDto, ConditionMarkDto, ConditionPhotoDto } from './rows';
export {
  BASELINE_MAX_AGE_DAYS, findBaseline, getConditionPhotoOriginalUrl, getConditionsForVoucher, getConditionsForVoucherStaff, type FindBaselineInput,
} from './store.read';
export {
  lockSection, parseSectionLocks, upsertCondition, type ConditionCaller, type UpsertConditionContext,
} from './store.write';
export {
  getConditionPhotoContext, linkConditionPhoto, linkConditionPhotoAsStaff, linkPhoto,
  type ConditionPhotoContext, type LinkPhotoInput, type LinkPhotoResult, type PhotoAccess,
} from './store.photos';
export { auditCondition, type ConditionAuditEvent, type ConditionAuditRef } from './audit';
export { PLATE_NORM_SQL, normalizePlate } from './rows';

/**
 * The template's condition hook for a section, or null (unknown section / no
 * condition). Reads an optional `condition` so this compiles before Task 1.6
 * adds the field to VoucherSection.
 */
export function conditionSpecFor(template: VoucherTemplate, sectionKey: string): SectionConditionSpec | null {
  const section = template.sections.find((s) => s.key === sectionKey);
  if (!section) return null;
  return (section as { condition?: SectionConditionSpec }).condition ?? null;
}
