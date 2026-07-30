// Pre-v2 allowlist for the traffic read endpoints. The /traffic page was
// proxy-gated (super_admin, branch_manager, traffic_controller) with
// rental_officer added by nav-config; the APIs themselves were login-only.
// Passed as `legacyRoles` so legacy mode matches the page's real audience.
import type { Role } from '@/types/auth';

export const TRAFFIC_VIEW_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'traffic_controller',
  'rental_officer',
];
