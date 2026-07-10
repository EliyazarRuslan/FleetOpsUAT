import StatusBadge from '@/components/ui/StatusBadge';
import { type UserRow } from '../_lib/types';
import UserActionsMenu from './UserActionsMenu';
import { PinIndicator, RoleBadges } from './userDisplay';
import { displayName, userRoles, formatLastLogin } from './userDisplay.helpers';

interface UsersListProps {
  users: UserRow[];
  currentUserId?: number;
  onEdit: (u: UserRow) => void;
  onSetPin: (u: UserRow) => void;
  onResetPassword: (u: UserRow) => void;
  onChangeStatus: (u: UserRow) => void;
  onMobileSelect: (u: UserRow) => void;
}

/** Populated user list: desktop/tablet table plus a mobile card stack. */
export default function UsersList({
  users,
  currentUserId,
  onEdit,
  onSetPin,
  onResetPassword,
  onChangeStatus,
  onMobileSelect,
}: UsersListProps) {
  return (
    <div className="card overflow-hidden p-0">
      {/* Desktop / Tablet table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-neutral-50/80">
              <th className="px-4 py-3 text-left label-th">Name</th>
              <th className="px-4 py-3 text-left label-th">Email</th>
              <th className="px-4 py-3 text-left label-th">Role</th>
              <th className="px-4 py-3 text-left label-th">Status</th>
              <th className="px-4 py-3 text-left label-th">Last Login</th>
              <th className="px-4 py-3 text-right label-th">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-neutral-50/50">
                <td className="px-4 py-2.5 font-semibold text-charcoal">
                  <span className="inline-flex items-center gap-1.5">
                    {displayName(u)}
                    {u.has_pin && <PinIndicator />}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-neutral-600">{u.email}</td>
                <td className="px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => onEdit(u)}
                    title="Edit roles"
                    className="flex flex-wrap gap-1 rounded-md p-0.5 text-left hover:bg-neutral-100"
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
                    onSetPin={() => onSetPin(u)}
                    onResetPassword={() => onResetPassword(u)}
                    onChangeStatus={() => onChangeStatus(u)}
                    changeStatusDisabled={currentUserId === u.id}
                    changeStatusLabel={u.status === 'active' ? 'Deactivate user' : 'Reactivate user'}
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
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-charcoal text-sm inline-flex items-center gap-1.5">
                  {displayName(u)}
                  {u.has_pin && <PinIndicator />}
                </p>
                <p className="text-xs text-neutral-500 truncate">{u.email}</p>
              </div>
              <StatusBadge tone={u.status === 'active' ? 'success' : 'neutral'} size="sm" className="shrink-0 capitalize">
                {u.status}
              </StatusBadge>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5 min-w-0">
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
