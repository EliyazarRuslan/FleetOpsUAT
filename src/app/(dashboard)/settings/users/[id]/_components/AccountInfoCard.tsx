import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import StatusBadge from '@/components/ui/StatusBadge';
import { lockState } from '@/lib/login-lockout';
import type { UserRow } from '../../../_lib/types';
import { formatLastLogin } from '../../../_components/userDisplay.helpers';
import DetailCard from './DetailCard';
import type { Draft, SetDraftField } from './draft';

const metaRow = 'flex items-center justify-between gap-3 py-2 text-xs';

const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

/** Read-only username, status toggle, login/created timestamps, the sign-in lock row (with its
 *  Unlock action) and the reset-password entry point. */
export default function AccountInfoCard({
  target,
  draft,
  set,
  selfEdit,
  onResetPassword,
  onUnlock,
  unlockPending,
}: {
  target: UserRow;
  draft: Draft;
  set: SetDraftField;
  /** Editing own account — status is locked so an admin can't deactivate themselves. */
  selfEdit: boolean;
  onResetPassword: () => void;
  onUnlock: () => void;
  unlockPending: boolean;
}) {
  const lock = lockState(target.locked_until);
  return (
    <DetailCard title="Account Information">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <span className="label-th">User Name</span>
          <p className="mt-1.5 flex h-9 items-center gap-1.5 truncate rounded-lg border border-neutral-200 bg-[var(--color-muted-bg)] px-3 text-sm text-neutral-500">
            {target.email}
            <svg className="size-3.5 shrink-0 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
            </svg>
          </p>
        </div>
        <div className="min-w-0">
          <Select
            label="Status"
            options={STATUS_OPTIONS}
            value={draft.status}
            onChange={(e) => set('status', e.target.value as Draft['status'])}
            disabled={selfEdit}
          />
          {selfEdit && <p className="mt-1 text-xs text-neutral-400">You cannot change your own status.</p>}
        </div>
      </div>
      <div className="mt-5 divide-y divide-neutral-100 border-t border-neutral-100 pt-2">
        {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of server-provided ISO strings */}
        <div className={metaRow} suppressHydrationWarning>
          <span className="text-neutral-500">Last login</span>
          <span className="font-medium text-charcoal">{formatLastLogin(target.last_login_at)}</span>
        </div>
        {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of server-provided ISO strings */}
        <div className={metaRow} suppressHydrationWarning>
          <span className="text-neutral-500">Created</span>
          <span className="font-medium text-charcoal">{formatLastLogin(target.created_at)}</span>
        </div>
        {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- lock state compares a server ISO string with the client clock */}
        <div className={metaRow} suppressHydrationWarning>
          <span className="text-neutral-500">Sign-in lock</span>
          <span className="flex items-center gap-2">
            {lock === 'none' && <span className="font-medium text-charcoal">None</span>}
            {lock === 'temporary' && (
              <StatusBadge tone="warning" size="sm">
                Locked until {formatLastLogin(target.locked_until)}
              </StatusBadge>
            )}
            {lock === 'permanent' && (
              <StatusBadge tone="danger" size="sm">Locked — admin unlock required</StatusBadge>
            )}
            {lock !== 'none' && (
              <Button variant="command" size="sm" onClick={onUnlock} disabled={unlockPending}>
                {unlockPending ? 'Unlocking…' : 'Unlock'}
              </Button>
            )}
          </span>
        </div>
        <div className={metaRow}>
          <span className="text-neutral-500">Password</span>
          <span className="flex items-center gap-2">
            {target.must_change_password && (
              <StatusBadge tone="warning" size="sm">Change required</StatusBadge>
            )}
            <Button variant="command" size="sm" onClick={onResetPassword}>
              Reset Password
            </Button>
          </span>
        </div>
      </div>
    </DetailCard>
  );
}
