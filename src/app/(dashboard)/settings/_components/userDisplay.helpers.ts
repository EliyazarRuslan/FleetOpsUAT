import type { UserRow } from '../_lib/types';

/** Display name for a user, falling back through full name → first/last → email. */
export const displayName = (u: UserRow): string =>
  u.full_name?.trim() || `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || u.email;

/** Effective role list for a user (multi-role first, falling back to the single role). */
export const userRoles = (u: UserRow): string[] => (u.roles.length > 0 ? u.roles : [u.role]);

/** Up-to-two-letter initials for the avatar: first + last word, or first two letters of a lone word. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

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
