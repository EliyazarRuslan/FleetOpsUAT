/**
 * Pre-open QC catalog actions on the `pre-open` module, their default grants
 * and the view roles (spec 2026-11-02 §9). Seeded by
 * scripts/seed-preopen-qc-permissions.ts; super_admin bypasses every check,
 * so it never gets a row. qc-sign and override are sensitive (deny unless
 * granted).
 */
import type { Role } from '@/types/auth';

export const PREOPEN_ACTIONS = [
  'preopen:manage-actions',
  'preopen:waive-action',
  'preopen:workshop',
  'preopen:qc-sign',
  'preopen:override',
] as const;
export type PreopenAction = (typeof PREOPEN_ACTIONS)[number];

const OFFICE: readonly Role[] = ['cce', 'admin_team'];

const GRANTS_BY_ACTION: Readonly<Record<PreopenAction, readonly Role[]>> = {
  'preopen:manage-actions': OFFICE,
  'preopen:waive-action': ['cce', 'manager'],
  'preopen:workshop': OFFICE,
  'preopen:qc-sign': ['qc_lead'],
  'preopen:override': ['manager'],
};

export const PREOPEN_GRANTS: ReadonlyArray<{ role: Role; action: PreopenAction }> =
  PREOPEN_ACTIONS.flatMap((action) => GRANTS_BY_ACTION[action].map((role) => ({ role, action })));

/** Roles that may open the `/pre-open` page (module read). */
export const PREOPEN_VIEW_ROLES: readonly Role[] = ['cce', 'admin_team', 'traffic_controller', 'manager', 'qc_lead'];

/** Legacy role fallback for an action check: super_admin plus the default grants.
 *  Shared by the staff routes (M3) and the handover guard (M4). */
export function legacyRolesFor(action: PreopenAction): Role[] {
  return ['super_admin', ...GRANTS_BY_ACTION[action]];
}
