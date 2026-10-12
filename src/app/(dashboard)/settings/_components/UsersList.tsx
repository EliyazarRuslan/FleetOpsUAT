import Link from 'next/link';
import StatusBadge from '@/components/ui/StatusBadge';
import { type UserRow } from '../_lib/types';
import UserActionsMenu from './UserActionsMenu';
import ServiceAccountBadge from './ServiceAccountBadge';
import { RoleBadges, UserAvatar } from './userDisplay';
import { displayName, userRoles, formatLastLogin } from './userDisplay.helpers';

interface UsersListProps {
  users: UserRow[];
  currentUserId?: number;
  onEdit: (u: UserRow) => void;
  onResetPassword: (u: UserRow) => void;
  onChangeStatus: (u: UserRow) => void;
  onMobileSelect: (u: UserRow) => void;
}

/** Populated user list: desktop/tablet table plus a mobile card stack. */
export default function UsersList({
  users,
  currentUserId,
  onEdit,
  onResetPassword,
  onChangeStatus,
  onMobileSelect,
}: UsersListProps) {
  return (
    <div className="card overflow-hidden p-0">
      {/* Desktop / Tablet table — crm-list-table paints the gold thead band */}
      <div className="crm-list-table hidden md:block overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th className="px-4 py-3 text-left label-th">Full Name</th>
              <th className="px-4 py-3 text-left label-th">Roles</th>
              <th className="px-4 py-3 text-left label-th">Status</th>
              <th className="px-4 py-3 text-left label-th">Last Login</th>
              <th className="px-4 py-3 text-right label-th">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-neutral-50/50">
                <td className="px-4 py-2.5">
                  <Link
                    href={`/settings/users/${u.id}`}
                    className="group flex items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
                  >
                    <UserAvatar name={displayName(u)} />
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="block truncate text-sm font-semibold text-charcoal group-hover:text-[var(--color-primary-accessible)]">
                          {displayName(u)}
                        </span>
                        {u.is_service_account && <ServiceAccountBadge />}
                      </span>
                      <span className="block truncate text-xs text-neutral-500">{u.email}</span>
                    </span>
                  </Link>
                </td>
                <td className="px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => onEdit(u)}
                    title="Edit roles"
                    className="flex flex-wrap gap-1.5 rounded-md p-0.5 text-left hover:bg-neutral-100"
                  >
                    <RoleBadges roles={userRoles(u)} />
                  </button>
                </td>
                <td className="px-4 py-2.5">
                  <StatusBadge tone={u.status === 'active' ? 'success' : 'neutral'} size="sm" className="capitalize">
                    {u.status}
                  </StatusBadge>
                </td>
                {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                <td className="px-4 py-2.5 text-neutral-500 whitespace-nowrap" suppressHydrationWarning>{formatLastLogin(u.last_login_at)}</td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                  <UserActionsMenu
                    onEdit={() => onEdit(u)}
                    onResetPassword={() => onResetPassword(u)}
                    onChangeStatus={() => onChangeStatus(u)}
                    changeStatusDisabled={currentUserId === u.id}
                    changeStatusLabel={u.status === 'active' ? 'Deactivate user' : 'Reactivate user'}
                    changeStatusDanger={u.status === 'active'}
                    ariaLabel={`More actions for ${displayName(u)}`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden divide-y divide-neutral-100">
        {users.map((u) => (
          <button
            key={u.id}
            type="button"
            onClick={() => onMobileSelect(u)}
            className="w-full px-4 py-3 text-left hover:bg-neutral-50/50 transition-colors"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <UserAvatar name={displayName(u)} size="sm" />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-charcoal text-sm">{displayName(u)}</p>
                  {u.is_service_account && <ServiceAccountBadge />}
                  <p className="truncate text-xs text-neutral-500">{u.email}</p>
                </div>
              </div>
              <StatusBadge tone={u.status === 'active' ? 'success' : 'neutral'} size="sm" className="shrink-0 capitalize">
                {u.status}
              </StatusBadge>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-2 min-w-0">
              <RoleBadges roles={userRoles(u)} />
              <span className="text-xs text-neutral-400 truncate min-w-0 whitespace-nowrap" suppressHydrationWarning>
                {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; parent already suppresses hydration warning */}
                {u.last_login_at ? formatLastLogin(u.last_login_at) : 'Never logged in'}
              </span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
