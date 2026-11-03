// Vehicle checks (admin web page, spec §6.10) — access-control constants.
//
// In the Access Control v2 catalog (src/lib/accessCatalog/core.ts): v2 mode is
// deny-by-default — super_admin or an explicit `role::vehicle-checks::__module__`
// grant (seeded alongside vehicle-history). In legacy mode the allowlist below applies; it
// mirrors Vehicle History (VEHICLE_HISTORY_ROLES), where condition entries
// also surface: everyone who works a vehicle through its life, not field
// roles (ccr / srt / driver) or finance.
import type { Role } from '@/types/auth';
import { VEHICLE_HISTORY_ROLES } from '@/server/vehicleHistory/access';

export const VEHICLE_CHECKS_MODULE = 'vehicle-checks';

export const VEHICLE_CHECKS_ROLES: Role[] = [...VEHICLE_HISTORY_ROLES];
