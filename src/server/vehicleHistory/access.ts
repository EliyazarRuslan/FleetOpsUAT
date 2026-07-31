// Vehicle History — access-control constants.
//
// One module in the Access Control v2 catalog (src/lib/accessCatalog/core.ts).
// It owns no editable fields: the timeline is read-only by construction, every
// row is written by the module that owns it. `export` is the only action.
import type { Role } from '@/types/auth';

export const VEHICLE_HISTORY_MODULE = 'vehicle-history';
export const VEHICLE_HISTORY_EXPORT_ACTION = 'export';

/** Pre-v2 allowlist. Everyone who works a vehicle through its life can look
 *  its history up; finance/mobile-only roles cannot. */
export const VEHICLE_HISTORY_ROLES: Role[] = [
  'super_admin', 'branch_manager', 'cce', 'customer_service',
  'rental_officer', 'traffic_controller', 'recovery_team',
];
