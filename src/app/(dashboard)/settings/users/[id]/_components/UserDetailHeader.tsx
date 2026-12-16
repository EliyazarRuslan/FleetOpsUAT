import Link from 'next/link';
import { FOCUS_RING } from '@/components/ui/controlStates';
import StatusBadge from '@/components/ui/StatusBadge';
import { humanizeRole, type UserRow } from '../../../_lib/types';
import { displayName, userRoles } from '../../../_components/userDisplay.helpers';
import { UserAvatar } from '../../../_components/userDisplay';
import ServiceAccountBadge from '../../../_components/ServiceAccountBadge';

/** Avatar + name/email/roles line, status badge and back link. */
export default function UserDetailHeader({ target }: { target: UserRow }) {
  const roles = userRoles(target);
  return (
    <div className="signature-page-header flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-center gap-4">
        <UserAvatar name={displayName(target)} />
        <div>
          <p className="label-th">Administration</p>
          <h1 className="page-title">{displayName(target)}</h1>
          <p className="mt-0.5 text-sm text-neutral-500">
            {target.email}
            {roles.length > 0 && ` · ${roles.map(humanizeRole).join(', ')}`}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        {target.is_service_account && <ServiceAccountBadge />}
        <StatusBadge tone={target.status === 'active' ? 'success' : 'neutral'} className="capitalize">
          {target.status}
        </StatusBadge>
        <Link
          href="/settings?section=users"
          data-variant="command"
          className={`dashboard-button dashboard-control hidden min-h-8 items-center justify-center rounded-md border border-[var(--color-control-border)] bg-[var(--color-command-bg)] px-3 text-xs font-medium text-[var(--color-command-fg)] transition-colors hover:bg-[var(--color-command-hover-bg)] active:bg-[var(--color-command-active-bg)] sm:inline-flex ${FOCUS_RING}`}
        >
          ← Back to users
        </Link>
      </div>
    </div>
  );
}
