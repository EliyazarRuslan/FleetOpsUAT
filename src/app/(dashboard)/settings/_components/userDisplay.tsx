import { cn } from '@/lib/utils';
import { humanizeRole } from '../_lib/types';

/* GB CRM-style outlined role chips + initials avatar (settings user lists). */

/** Render at most two role chips, collapsing the rest into a "+N". */
export function RoleBadges({ roles }: { roles: string[] }) {
  const shown = roles.slice(0, 2);
  const rest = roles.slice(2);
  const chip =
    'inline-flex shrink-0 items-center rounded-full border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-xs font-medium text-neutral-700';
  return (
    <>
      {shown.map((r) => (
        <span key={r} className={chip}>
          {humanizeRole(r)}
        </span>
      ))}
      {rest.length > 0 && (
        <span className={chip} title={rest.map(humanizeRole).join(', ')}>
          +{rest.length}
        </span>
      )}
    </>
  );
}

/* Deterministic avatar palette — gold for a few, slate ramp for the rest,
   mirroring the GB CRM user list. */
const AVATAR_TONES = [
  'bg-[var(--color-primary-dark)] text-white',
  'bg-[var(--color-neutral-500)] text-white',
  'bg-[var(--color-neutral-600)] text-white',
  'bg-[var(--color-neutral-400)] text-white',
] as const;

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

export function UserAvatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) % 997;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold',
        size === 'md' ? 'size-9 text-xs' : 'size-8 text-3xs',
        AVATAR_TONES[hash % AVATAR_TONES.length],
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
