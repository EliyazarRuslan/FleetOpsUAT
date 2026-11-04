import Avatar, { type AvatarSize } from '@/components/ui/Avatar';
import { humanizeRole } from '../_lib/types';

/* GB CRM-style outlined role chips + initials avatar (settings user lists). */

/** Render at most two role chips, collapsing the rest into a "+N". */
export function RoleBadges({ roles }: { roles: string[] }) {
  const shown = roles.slice(0, 2);
  const rest = roles.slice(2);
  const chip =
    'inline-flex max-w-full items-center truncate rounded-sm border border-[var(--color-warm-border)] bg-surface-raised px-2.5 py-0.5 text-xs font-medium text-neutral-700';
  return (
    <>
      {shown.map((r) => (
        <span key={r} className={chip} title={humanizeRole(r)}>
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

/** Initials avatar for settings user lists — the shared slate Avatar. */
export function UserAvatar({ name, size = 'md' }: { name: string; size?: AvatarSize }) {
  return <Avatar name={name} size={size} />;
}
