import { cn } from '@/lib/utils';
import { initialsOf } from '@/lib/format/person';

/* ----------------------------------------------------------------------------
 * Avatar — the one initials avatar for a person.
 *
 * Every person gets the same slate background and white initials, so the
 * colour never reads as a role or status. Roles belong in labelled badges and
 * availability in a separate indicator. Always circular — avatars are the
 * deliberate exception to the 4/6px radius ladder.
 * -------------------------------------------------------------------------- */

const SIZE = {
  sm: 'size-8 text-2xs',
  md: 'size-9 text-xs',
} as const;

export type AvatarSize = keyof typeof SIZE;

interface AvatarProps {
  name: string | null | undefined;
  size?: AvatarSize;
  className?: string;
}

export default function Avatar({ name, size = 'md', className }: AvatarProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full bg-[var(--color-avatar-bg)] font-semibold leading-none text-[var(--color-avatar-fg)]',
        SIZE[size],
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
