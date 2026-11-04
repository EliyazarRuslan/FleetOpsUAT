/**
 * Who may book a vehicle out: create Command Center jobs, or work the
 * replacement / rental registers. Shared by the booking-guard hint endpoints
 * (GET /api/accidents/hold, GET /api/pre-open/status).
 */
import { canCreateInModule, canViewModule } from '@/server/fieldPermissions';

export async function mayBookVehicles(roles: string[]): Promise<boolean> {
  const checks = await Promise.all([
    canCreateInModule(roles, 'detailing'),
    canViewModule(roles, 'vehicle-availability'),
    canViewModule(roles, 'open-rentals'),
  ]);
  return checks.some(Boolean);
}
