// Pre-v2 allowlist for the breakdown/recovery write endpoints. These routes
// were login-only before Access Control v2; this array is the intended
// allowlist and is passed to the accessControl helpers as `legacyRoles` so the
// legacy-mode fallback matches the Recoveries page's actual audience.
import type { Role } from '@/types/auth';

export const RECOVERY_WRITE_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'customer_service',
  'rental_officer',
  'recovery_team',
  'cce',
  'traffic_controller',
];
