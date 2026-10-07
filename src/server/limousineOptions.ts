/** Shared bits of the Limousine dropdown-options routes (fc_limousine_options). */
import type { Role } from '@/types/auth';

/** Same writers as limousine accounts. */
export const LIMOUSINE_WRITE_ROLES: Role[] = ['super_admin', 'branch_manager', 'customer_service', 'rental_officer'];

/** SQL Server "Invalid object name" — the migration hasn't been run yet. */
export function isMissingTable(error: unknown): boolean {
  return (error as { number?: number })?.number === 208;
}

export const MISSING_TABLE_ERROR = 'Dropdown lists are not set up yet — run scripts/add-limousine-options-table.ts';
