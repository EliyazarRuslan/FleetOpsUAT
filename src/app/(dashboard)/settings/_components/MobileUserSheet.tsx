'use client';

import Link from 'next/link';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { type UserRow } from '../_lib/types';
import { RoleBadges } from './userDisplay';
import { displayName, userRoles, formatLastLogin } from './userDisplay.helpers';

interface MobileUserSheetProps {
  target: UserRow | null;
  onClose: () => void;
  currentUserId?: number;
  onEdit: (u: UserRow) => void;
  onResetPassword: (u: UserRow) => void;
  onChangeStatus: (u: UserRow) => void;
}

/** Mobile action sheet — quick access to edit / password / status. */
export default function MobileUserSheet({
  target,
  onClose,
  currentUserId,
  onEdit,
  onResetPassword,
  onChangeStatus,
}: MobileUserSheetProps) {
  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      variant="drawer"
      size="sm"
      title={target ? displayName(target) : 'User'}
      description={target?.email}
    >
      {target && (
        <div className="space-y-5">
          <div className="space-y-1 rounded-lg bg-neutral-50 p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <RoleBadges roles={userRoles(target)} />
              <StatusBadge tone={target.status === 'active' ? 'success' : 'neutral'} size="sm" className="capitalize">{target.status}</StatusBadge>
            </div>
            {target.phone && <p className="pt-1 text-xs text-neutral-500">Contact: {target.phone}</p>}
          </div>

          <div className="space-y-2">
            <Button variant="primary" className="w-full" onClick={() => onEdit(target)}>Edit details</Button>
            <Button variant="outline" className="w-full" onClick={() => onResetPassword(target)}>Reset password</Button>
            <Button
              variant={target.status === 'active' ? 'danger' : 'outline'}
              className="w-full"
              onClick={() => onChangeStatus(target)}
              disabled={currentUserId === target.id}
            >
              {target.status === 'active' ? 'Deactivate user' : 'Reactivate user'}
            </Button>
            {currentUserId === target.id && <p className="text-xs text-neutral-500">You cannot change your own status.</p>}
          </div>

          <div className="space-y-1 pt-2 text-xs text-neutral-500">
            {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
            <div className="flex justify-between"><span>Last login</span><span className="whitespace-nowrap" suppressHydrationWarning>{formatLastLogin(target.last_login_at)}</span></div>
            {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
            <div className="flex justify-between"><span>Created</span><span suppressHydrationWarning>{new Date(target.created_at).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' })}</span></div>
            <Link href={`/settings/users/${target.id}`} className="interactive mt-2 inline-block rounded font-medium text-[var(--color-primary-accessible)] hover:underline">
              Open full profile
            </Link>
          </div>
        </div>
      )}
    </Modal>
  );
}
