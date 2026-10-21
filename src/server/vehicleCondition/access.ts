// Vehicle checks (admin web page, spec §6.10) — access-control constants.
//
// Not yet in the Access Control v2 catalog (Task 4.x adds it), so in v2 mode
// only super_admin or an explicit `role::vehicle-checks::__module__` grant
// passes — deny-by-default. In legacy mode the allowlist below applies; it
// mirrors Vehicle History (VEHICLE_HISTORY_ROLES), where condition entries
// also surface: everyone who works a vehicle through its life, not field
// roles (ccr / srt / driver) or finance.
import type { Role } from '@/types/auth';
import { VEHICLE_HISTORY_ROLES } from '@/server/vehicleHistory/access';

export const VEHICLE_CHECKS_MODULE = 'vehicle-checks';

export const VEHICLE_CHECKS_ROLES: Role[] = [...VEHICLE_HISTORY_ROLES];
