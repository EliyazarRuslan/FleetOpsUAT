// Pre-v2 allowlist for the workshop write endpoints. These routes were
// login-only before Access Control v2; this array is the intended allowlist and
// is passed to the accessControl helpers as `legacyRoles` so legacy mode
// matches the Workshop page's actual audience.
import type { Role } from '@/types/auth';

export const WORKSHOP_WRITE_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'rental_officer',
  'workshop_staff',
  'inspector',
  'cce',
  'customer_service',
];
