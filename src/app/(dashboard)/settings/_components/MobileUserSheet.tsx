import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { type UserRow } from '../_lib/types';
import { PinIndicator, RoleBadges } from './userDisplay';
import { displayName, userRoles, formatLastLogin } from './userDisplay.helpers';

interface MobileUserSheetProps {
  target: UserRow | null;
  onClose: () => void;
  currentUserId?: number;
  onEdit: (u: UserRow) => void;
  onSetPin: (u: UserRow) => void;
  onResetPassword: (u: UserRow) => void;
  onChangeStatus: (u: UserRow) => void;
}

/** Mobile action sheet — quick access to edit / PIN / password / status. */
export default function MobileUserSheet({
  target,
  onClose,
  currentUserId,
  onEdit,
  onSetPin,
  onResetPassword,
  onChangeStatus,
}: MobileUserSheetProps) {
  return (
    <Dialog
      isOpen={target !== null}
      onClose={onClose}
      variant="drawer-right"
      ariaLabel="User actions"
    >
      {target && (
        <div className="p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-charcoal">User</h3>
            <button type="button" onClick={onClose} className="size-8 rounded-lg hover:bg-neutral-100 flex items-center justify-center" aria-label="Close">
              <svg className="size-4 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>

          <div className="rounded-lg bg-neutral-50 p-4 space-y-1">
            <p className="text-sm font-semibold text-charcoal">{displayName(target)}</p>
            <p className="text-xs text-neutral-500">{target.email}</p>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <RoleBadges roles={userRoles(target)} />
              <StatusBadge tone={target.status === 'active' ? 'success' : 'neutral'} size="sm" className="capitalize">{target.status}</StatusBadge>
              {target.has_pin && (
                <span className="inline-flex items-center gap-1 text-xs text-neutral-500">
                  <PinIndicator /> PIN set
                </span>
              )}
            </div>
            {target.phone && <p className="text-xs text-neutral-500 pt-1">Contact: {target.phone}</p>}
          </div>

          <div className="space-y-2">
            <Button variant="primary" className="w-full" onClick={() => onEdit(target)}>Edit Details</Button>
            <Button variant="outline" className="w-full" onClick={() => onSetPin(target)}>Set Check-in PIN</Button>
            <Button variant="outline" className="w-full" onClick={() => onResetPassword(target)}>Reset Password</Button>
            <button
              type="button"
              onClick={() => onChangeStatus(target)}
              disabled={currentUserId === target.id}
              className={`h-9 w-full rounded-lg text-xs font-semibold text-white disabled:opacity-50 ${target.status === 'active' ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}
            >
              {target.status === 'active' ? 'Deactivate User' : 'Reactivate User'}
            </button>
            {currentUserId === target.id && <p className="text-xs text-neutral-400">You cannot change your own status.</p>}
          </div>

          <div className="pt-2 space-y-1 text-xs text-neutral-500">
            {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
            <div className="flex justify-between"><span>Last login</span><span className="whitespace-nowrap" suppressHydrationWarning>{formatLastLogin(target.last_login_at)}</span></div>
            {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
            <div className="flex justify-between"><span>Created</span><span suppressHydrationWarning>{new Date(target.created_at).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' })}</span></div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
