/**
 * Pre-open QC catalog actions on the `pre-open` module, their default grants
 * and the view roles (spec 2026-11-02 §9). Seeded by
 * scripts/seed-preopen-qc-permissions.ts; super_admin bypasses every check,
 * so it never gets a row. qc-sign and override are sensitive (deny unless
 * granted).
 *
 * Under Access Control v2 a role with no row for a NON-sensitive action is
 * allowed it whenever it can view the module. So the seed also writes an
 * explicit deny for every view role an action does not grant — otherwise
 * traffic_controller / qc_lead / manager would gain manage-actions,
 * waive-action and workshop the moment they get module view.
 */
import type { Role } from '@/types/auth';
import { MODULE_READ_FIELD, actionFieldName } from '@/lib/accessCatalog/types';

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

/** One fc_field_permissions row the seed writes for module `pre-open`. */
export interface PreopenSeedRow {
  role: Role;
  field: string;
  canEdit: boolean;
}

function actionRows(action: PreopenAction): PreopenSeedRow[] {
  const granted = new Set<Role>(GRANTS_BY_ACTION[action]);
  const field = actionFieldName(action);
  const grants = [...granted].map((role) => ({ role, field, canEdit: true }));
  const denies = PREOPEN_VIEW_ROLES
    .filter((role) => !granted.has(role))
    .map((role) => ({ role, field, canEdit: false }));
  return [...grants, ...denies];
}

/** Every row the seed writes: module view for the view roles, then per action
 *  a grant for each granted role and an explicit deny for every other view
 *  role (v2 would otherwise allow a non-sensitive action to any viewer). */
export const PREOPEN_SEED_ROWS: ReadonlyArray<PreopenSeedRow> = [
  ...PREOPEN_VIEW_ROLES.map((role) => ({ role, field: MODULE_READ_FIELD, canEdit: true })),
  ...PREOPEN_ACTIONS.flatMap(actionRows),
];
