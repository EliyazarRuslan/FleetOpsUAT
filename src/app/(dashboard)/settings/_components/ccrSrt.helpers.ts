import { MOBILE_ONLY_ROLES } from '../_lib/types';

export const MOBILE_ONLY_ROLE_SET = new Set<string>(MOBILE_ONLY_ROLES);

/** Single-pass pick of a user's mobile-only roles (Set lookup, no filter+map chain). */
export function mobileRolesOf(roles: string[]): string[] {
  const out: string[] = [];
  for (const r of roles) if (MOBILE_ONLY_ROLE_SET.has(r)) out.push(r);
  return out;
}
