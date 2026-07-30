import StatusBadge from '@/components/ui/StatusBadge';
import { roleTone, humanizeRole } from '../_lib/types';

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
