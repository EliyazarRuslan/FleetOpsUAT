/**
 * Accident management catalog actions on the `accidents` module and their
 * default grants (spec 2026-10-23 §2.7, §9). Seeded by
 * scripts/seed-accident-management-permissions.ts; super_admin bypasses every
 * check, so it never gets a row. Mobile CCR / SRT may create and sign
 * statements for jobs they can access, but never reveal NRIC.
 */
import type { Role } from '@/types/auth';

export const ACCIDENT_MANAGEMENT_ACTIONS = [
  'report-create', 'report-void', 'set-status', 'edit-costs', 'reveal-nric', 'override-hold', 'email-report', 'edit-case', 'export',
] as const;
export type AccidentManagementAction = (typeof ACCIDENT_MANAGEMENT_ACTIONS)[number];

const OFFICE: Role[] = ['cce', 'admin_team'];

const GRANTS_BY_ACTION: Record<AccidentManagementAction, Role[]> = {
  'report-create': [...OFFICE, 'ccr', 'srt'],
  'report-void': OFFICE,
  'set-status': OFFICE,
  'edit-costs': OFFICE,
  'reveal-nric': ['cce', 'manager'],
  'override-hold': ['manager'],
  'email-report': OFFICE,
  'edit-case': OFFICE,
  export: [...OFFICE, 'manager'],
};

export const ACCIDENT_MANAGEMENT_GRANTS: ReadonlyArray<{ role: Role; action: AccidentManagementAction }> =
  ACCIDENT_MANAGEMENT_ACTIONS.flatMap((action) => GRANTS_BY_ACTION[action].map((role) => ({ role, action })));
