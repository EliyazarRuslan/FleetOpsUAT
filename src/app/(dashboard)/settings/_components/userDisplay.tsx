import StatusBadge from '@/components/ui/StatusBadge';
import { roleTone, humanizeRole } from '../_lib/types';

/** Subtle muted key icon shown when a check-in PIN is set. */
export function PinIndicator() {
  return (
    <svg
      className="size-3.5 shrink-0 text-neutral-400"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
      aria-label="PIN set"
    >
      <title>PIN set</title>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 7a4 4 0 11-5.292 3.79L4 16.5V20h3.5l1.21-1.21A4 4 0 1015 7z" />
    </svg>
  );
}

/** Render at most two role badges, collapsing the rest into a neutral "+N". */
export function RoleBadges({ roles }: { roles: string[] }) {
  const shown = roles.slice(0, 2);
  const rest = roles.slice(2);
  return (
    <>
      {shown.map((r) => (
        <StatusBadge key={r} tone={roleTone(r)} size="sm" className="shrink-0">
          {humanizeRole(r)}
        </StatusBadge>
      ))}
      {rest.length > 0 && (
        <span className="inline-flex shrink-0" title={rest.map(humanizeRole).join(', ')}>
          <StatusBadge tone="neutral" size="sm">
            +{rest.length}
          </StatusBadge>
        </span>
      )}
    </>
  );
}
