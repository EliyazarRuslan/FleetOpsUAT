// Global search — which entities this user may search, decided before any SQL.
//
// Each gate mirrors the list/search route that already serves the entity to
// this user, with the same module and the same legacy allowlist, so legacy
// and v2 behaviour cannot drift (src/app/api/__contract__/search.authz…):
//   vehicle  ⇔ GET /api/fleet (fleet-listing) ∨ GET /api/vehicle-history/suggest
//   job      ⇔ GET /api/detailing/search (detailing)
//   customer ⇔ GET /api/customers (customers)
import type { AuthUser } from '@/types/auth';
import { canViewModuleFor } from '@/server/accessControl';
import { VEHICLE_HISTORY_MODULE, VEHICLE_HISTORY_ROLES } from '@/server/vehicleHistory/access';

export const FLEET_LISTING_MODULE = 'fleet-listing';
export const DETAILING_MODULE = 'detailing';
export const CUSTOMERS_MODULE = 'customers';

export interface SearchAccess {
  fleetListing: boolean;
  vehicleHistory: boolean;
  /** vehicle group searched when either vehicle surface is viewable. */
  vehicle: boolean;
  job: boolean;
  customer: boolean;
}

export async function resolveSearchAccess(user: AuthUser): Promise<SearchAccess> {
  const [fleetListing, vehicleHistory, job, customer] = await Promise.all([
    canViewModuleFor(user, FLEET_LISTING_MODULE),
    canViewModuleFor(user, VEHICLE_HISTORY_MODULE, { legacyRoles: VEHICLE_HISTORY_ROLES }),
    canViewModuleFor(user, DETAILING_MODULE),
    canViewModuleFor(user, CUSTOMERS_MODULE),
  ]);
  return { fleetListing, vehicleHistory, vehicle: fleetListing || vehicleHistory, job, customer };
}
