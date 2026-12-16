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

/** Status (below xl) and last login (below 2xl), stacked under the email where their columns are hidden. */
function UserSecondaryLine({ user }: { user: UserRow }) {
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 2xl:hidden">
      <StatusBadge tone={user.status === 'active' ? 'success' : 'neutral'} size="sm" className="capitalize xl:hidden">
        {user.status}
      </StatusBadge>
      {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element suppresses hydration warning */}
      <span className="truncate text-xs text-neutral-500" suppressHydrationWarning>
        {user.last_login_at ? `Last login ${formatLastLogin(user.last_login_at)}` : 'Never logged in'}
      </span>
    </span>
  );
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
      <div className="crm-list-table hidden md:block">
        {/* Fixed layout so the table never outgrows the pane: the name truncates,
            Status folds into the name cell below xl and Last login below 2xl
            (both stay on the user's page). */}
        <table className="w-full table-fixed text-xs">
          <thead>
            <tr>
              <th className="px-4 py-3 text-left label-th">Full name</th>
              <th className="w-[38%] px-4 py-3 text-left label-th xl:w-[30%]">Roles</th>
              <th className="hidden w-24 px-4 py-3 text-left label-th xl:table-cell">Status</th>
              <th className="hidden w-40 px-4 py-3 text-left label-th 2xl:table-cell">Last login</th>
              <th className="w-28 px-3 py-3 text-right label-th"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-neutral-50/50">
                <td className="px-4 py-2.5">
                  <Link
                    href={`/settings/users/${u.id}`}
                    className="group flex min-w-0 items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                  >
                    <UserAvatar name={displayName(u)} />
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="block truncate text-sm font-semibold text-ink group-hover:text-[var(--color-primary-accessible)]" title={displayName(u)}>
                          {displayName(u)}
                        </span>
                        {u.is_service_account && <ServiceAccountBadge className="shrink-0" />}
                      </span>
                      <span className="block truncate text-xs text-neutral-500" title={u.email}>{u.email}</span>
                      <UserSecondaryLine user={u} />
                    </span>
                  </Link>
                </td>
                <td className="px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => onEdit(u)}
                    title="Edit roles"
                    aria-label={`Edit roles for ${displayName(u)}`}
                    className="interactive touch-hit flex max-w-full flex-wrap gap-1.5 rounded-md p-0.5 text-left hover:bg-neutral-100"
                  >
                    <RoleBadges roles={userRoles(u)} />
                  </button>
                </td>
                <td className="hidden px-4 py-2.5 xl:table-cell">
                  <StatusBadge tone={u.status === 'active' ? 'success' : 'neutral'} size="sm" className="capitalize">
                    {u.status}
                  </StatusBadge>
                </td>
                {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                <td className="hidden px-4 py-2.5 text-neutral-500 2xl:table-cell" suppressHydrationWarning>{formatLastLogin(u.last_login_at)}</td>
                <td className="px-3 py-2.5 text-right whitespace-nowrap">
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
            className="dashboard-touch w-full px-4 py-3 text-left hover:bg-neutral-50/50 transition-colors"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <UserAvatar name={displayName(u)} size="sm" />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-ink text-sm">{displayName(u)}</p>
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
              <span className="text-xs text-neutral-500 truncate min-w-0 whitespace-nowrap" suppressHydrationWarning>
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
