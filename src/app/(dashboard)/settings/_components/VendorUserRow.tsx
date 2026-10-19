'use client';

import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { fmtSgDateTime } from '@/lib/sgTime';
import { vendorUserStatus, type VendorUser, type VendorUserAction } from './vendorUsers.helpers';

interface VendorUserRowProps {
  user: VendorUser;
  busy: boolean;
  onAction: (user: VendorUser, action: VendorUserAction) => void;
}

export default function VendorUserRow({ user, busy, onAction }: VendorUserRowProps) {
  const status = vendorUserStatus(user);
  return (
    <tr className="hover:bg-neutral-50/50">
      <td className="px-4 py-2.5 font-medium text-charcoal">{user.displayName}</td>
      <td className="px-4 py-2.5 text-neutral-600">{user.username}</td>
      <td className="px-4 py-2.5 text-neutral-600 tabular-nums">{user.lastLoginAt ? fmtSgDateTime(user.lastLoginAt) : 'Never'}</td>
      <td className="px-4 py-2.5">
        <StatusBadge tone={status.tone} size="sm">{status.label}</StatusBadge>
      </td>
      <td className="px-4 py-2.5 text-right">
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="compact" disabled={busy}onClick={() => onAction(user, 'reset')}
            aria-label={`Reset password for ${user.displayName}`}>
            Reset password
          </Button>
          {user.active ? (
            <Button variant="danger" size="compact" disabled={busy} onClick={() => onAction(user, 'deactivate')}
              aria-label={`Deactivate ${user.displayName}`}>
              Deactivate
            </Button>
          ) : (
            <Button variant="command" size="compact" disabled={busy} onClick={() => onAction(user, 'activate')}
              aria-label={`Activate ${user.displayName}`}>
              Activate
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}
