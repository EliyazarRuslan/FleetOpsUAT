import type { UserRow } from '../_lib/types';

/** Display name for a user, falling back through full name → first/last → email. */
export const displayName = (u: UserRow): string =>
  u.full_name?.trim() || `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || u.email;

/** Effective role list for a user (multi-role first, falling back to the single role). */
export const userRoles = (u: UserRow): string[] => (u.roles.length > 0 ? u.roles : [u.role]);

/** Single-line, compact last-login label (en-SG); never wraps at column width. */
export const formatLastLogin = (iso: string | null): string =>
  iso
    ? new Date(iso).toLocaleString('en-SG', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Singapore',
      })
    : 'Never';
