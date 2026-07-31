import type { Role } from '@/types/auth';

/** Pre-v2 allowlist for the Reports module — management and finance. Access
 *  Control v2 overrides this from fc_field_permissions; it only applies while
 *  the policy marker is absent (see src/server/accessControl.ts). */
export const REPORT_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

/** Access-catalog module + action the two report routes gate on. */
export const REPORTS_MODULE = 'reports';
export const REPORTS_EXPORT_ACTION = 'export';
