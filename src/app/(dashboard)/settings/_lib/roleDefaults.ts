import type { RoleEntry } from './useRoles';

/**
 * Roles a user form starts with. An existing user keeps exactly what they
 * hold; a new user starts with none, so no role (least of all a hidden one)
 * is ever granted by default — the admin has to pick.
 */
export function initialRoles(held: readonly string[] | undefined): string[] {
  return held && held.length > 0 ? [...held] : [];
}

/** Options for a role picker: visible roles, plus hidden ones the user already holds. */
export function pickableRoles<T extends Pick<RoleEntry, 'key' | 'hidden'>>(roles: readonly T[], held: readonly string[]): T[] {
  const heldSet = new Set(held);
  return roles.filter((r) => !r.hidden || heldSet.has(r.key));
}
