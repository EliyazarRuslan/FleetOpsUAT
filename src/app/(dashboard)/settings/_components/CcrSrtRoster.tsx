'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';

import { roleTone, humanizeRole, type UserRow } from '../_lib/types';
import { displayName } from './userDisplay.helpers';
import { mobileRolesOf } from './ccrSrt.helpers';
import { TableRowSkeleton, MobileCardSkeleton } from './skeletons';

/** Populated roster — desktop/tablet table plus mobile cards. */
function CcrSrtTable({ users }: { users: UserRow[] }) {
  return (
    <div className="card overflow-hidden p-0">
      {/* Desktop / Tablet table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-neutral-50/80">
              <th className="px-4 py-3 text-left label-th">Name</th>
              <th className="px-4 py-3 text-left label-th">Email</th>
              <th className="px-4 py-3 text-left label-th">Contact</th>
              <th className="px-4 py-3 text-left label-th">Role</th>
              <th className="px-4 py-3 text-left label-th">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-neutral-50/50">
                <td className="px-4 py-2.5 font-semibold text-charcoal">{displayName(u)}</td>
                <td className="px-4 py-2.5 text-neutral-600">{u.email}</td>
                <td className="px-4 py-2.5 text-neutral-600">{u.phone || '—'}</td>
                <td className="px-4 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {mobileRolesOf(u.roles).map((r) => (
                      <StatusBadge key={r} tone={roleTone(r)} size="sm" className="capitalize">
                        {humanizeRole(r)}
                      </StatusBadge>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  <StatusBadge tone={u.status === 'active' ? 'success' : 'danger'} size="sm">
                    {u.status}
                  </StatusBadge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden divide-y divide-neutral-100">
        {users.map((u) => (
          <div key={u.id} className="px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-charcoal text-sm">{displayName(u)}</p>
                <p className="text-xs text-neutral-500 truncate">{u.email}</p>
              </div>
              <StatusBadge tone={u.status === 'active' ? 'success' : 'danger'} size="sm" className="shrink-0">
                {u.status}
              </StatusBadge>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5 min-w-0">
              {mobileRolesOf(u.roles).map((r) => (
                <StatusBadge key={r} tone={roleTone(r)} size="sm" className="shrink-0 capitalize">
                  {humanizeRole(r)}
                </StatusBadge>
              ))}
              {u.phone && <span className="text-xs text-neutral-400 truncate min-w-0">{u.phone}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface CcrSrtRosterProps {
  errorMsg: string | null;
  showSkeleton: boolean;
  users: UserRow[];
  filteredUsers: UserRow[];
  search: string;
}

/** Section body: nothing while errored, skeleton on first load, then the
 *  empty / no-match states, then the roster. */
export default function CcrSrtRoster({ errorMsg, showSkeleton, users, filteredUsers, search }: CcrSrtRosterProps) {
  if (errorMsg) return null;

  if (showSkeleton) {
    return (
      <div className="card overflow-hidden p-0">
        <div className="hidden md:block" aria-busy="true" aria-label="Loading CCR/SRT users">
          {Array.from({ length: 4 }).map((_, i) => <TableRowSkeleton key={i} cols={5} />)}
        </div>
        <div className="md:hidden" aria-busy="true" aria-label="Loading CCR/SRT users">
          {Array.from({ length: 3 }).map((_, i) => <MobileCardSkeleton key={i} />)}
        </div>
      </div>
    );
  }

  if (users.length === 0) {
    return (
      <EmptyState
        title="No CCR/SRT users"
        description="Users with the CCR or SRT role will appear here."
      />
    );
  }

  if (filteredUsers.length === 0) {
    return (
      <EmptyState
        title={`No matches for “${search.trim()}”`}
        description="Try a different name, phone, or email."
      />
    );
  }

  return <CcrSrtTable users={filteredUsers} />;
}
