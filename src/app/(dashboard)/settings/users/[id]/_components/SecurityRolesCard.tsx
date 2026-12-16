import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { cn } from '@/lib/utils';
import Select from '@/components/ui/Select';
import { humanizeRole } from '../../../_lib/types';
import { useRoles, roleLabel } from '../../../_lib/useRoles';
import DetailCard from './DetailCard';

/** Subgrid of held roles (removable, last one locked) + an "add role" picker. */
export default function SecurityRolesCard({
  roles,
  onChange,
}: {
  roles: string[];
  onChange: (roles: string[]) => void;
}) {
  const { roles: allRoles } = useRoles();
  const held = new Set(roles);
  const lockedOn = roles.length === 1;

  // Hidden built-ins are never offered for adding; already-held roles drop out.
  const addableRoles = allRoles.flatMap((r) =>
    !r.hidden && !held.has(r.key) ? [{ value: r.key, label: roleLabel(r) }] : [],
  );

  const removeRole = (r: string) => {
    if (lockedOn) return;
    onChange(roles.filter((x) => x !== r));
  };

  return (
    <DetailCard
      title="Security Roles"
      badge={
        <span className="inline-flex size-5 items-center justify-center rounded-full bg-neutral-100 text-xs font-semibold text-neutral-600">
          {roles.length}
        </span>
      }
      bodyClassName="p-0"
    >
      <div className="subgrid-panel">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="px-6 py-2.5 text-left label-th">Role Name</th>
              <th className="w-12 px-4 py-2.5" aria-label="Remove" />
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {roles.map((r) => (
              <tr key={r}>
                <td className="px-6 py-3 text-ink">{humanizeRole(r)}</td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => removeRole(r)}
                    disabled={lockedOn}
                    aria-label={`Remove role ${humanizeRole(r)}`}
                    title={lockedOn ? 'At least one role is required' : undefined}
                    className={cn('interactive touch-hit rounded-md p-1 text-neutral-500 hover:text-[var(--status-danger-fg)]', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
                  >
                    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {addableRoles.length > 0 && (
        <div className="border-t border-neutral-100 px-4 py-3">
          <Select
            aria-label="Add role"
            options={addableRoles}
            value=""
            placeholder="+ Add role…"
            onChange={(e) => onChange([...roles, e.target.value])}
          />
        </div>
      )}
    </DetailCard>
  );
}
