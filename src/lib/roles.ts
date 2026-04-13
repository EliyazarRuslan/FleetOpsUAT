import type { Role } from '@/types/auth';

export const ROLE_DISPLAY_NAMES: Record<Role, string> = {
  super_admin: 'Super Admin',
  branch_manager: 'Branch Manager',
  customer_service: 'Customer Service',
  rental_officer: 'Rental Officer',
  inspector: 'Inspector',
  driver: 'Driver',
  finance: 'Finance',
  recovery_team: 'Recovery Team',
  traffic_controller: 'Traffic Controller',
  workshop_staff: 'Workshop Staff',
  wash_vendor: 'Wash Vendor',
  cce: 'CCE',
};

/** Roles that can manage operations across branches */
export const ADMIN_ROLES: readonly Role[] = [
  'super_admin',
  'branch_manager',
] as const;

/** Roles with full system access */
export const SUPER_ROLES: readonly Role[] = ['super_admin'] as const;

/** Roles that can view the command center wallboard */
export const COMMAND_CENTER_ROLES: readonly Role[] = [
  'super_admin',
  'branch_manager',
  'customer_service',
  'rental_officer',
  'traffic_controller',
] as const;

/** Roles that handle breakdown response */
export const BREAKDOWN_ROLES: readonly Role[] = [
  'super_admin',
  'branch_manager',
  'recovery_team',
  'traffic_controller',
] as const;

/** Roles that manage workshop operations */
export const WORKSHOP_ROLES: readonly Role[] = [
  'super_admin',
  'branch_manager',
  'workshop_staff',
] as const;

export function getRoleDisplayName(role: Role): string {
  return ROLE_DISPLAY_NAMES[role] ?? role;
}

export function hasRole(userRole: Role, allowedRoles: readonly Role[]): boolean {
  return allowedRoles.includes(userRole);
}

export function isAdmin(role: Role): boolean {
  return hasRole(role, ADMIN_ROLES);
}
