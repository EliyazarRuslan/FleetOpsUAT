'use client';

import { useMemo, useState } from 'react';
import Input from '@/components/ui/Input';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';

import { roleTone, humanizeRole, MOBILE_ONLY_ROLES, type UserRow } from '../_lib/types';
import { useSettingsUsers } from '../_lib/useSettingsUsers';
import { ErrorBanner, TableRowSkeleton, MobileCardSkeleton } from './skeletons';

const displayName = (u: UserRow): string =>
  u.full_name?.trim() || `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || u.email;

const MOBILE_ONLY_ROLE_SET = new Set<string>(MOBILE_ONLY_ROLES);

/** Single-pass pick of a user's mobile-only roles (Set lookup, no filter+map chain). */
function mobileRolesOf(roles: string[]): string[] {
  const out: string[] = [];
  for (const r of roles) if (MOBILE_ONLY_ROLE_SET.has(r)) out.push(r);
  return out;
}

/** Read-only roster of CCR/SRT (mobile-only) users. Shares the
 *  `settings-users` query cache with UsersSection — no extra endpoint. */
export default function CcrSrtSection() {
  const [search, setSearch] = useState('');
  const { data, isLoading, isError, error, refetch } = useSettingsUsers();

  const users = (data?.data ?? []).filter((u) =>
    u.roles.some((r) => MOBILE_ONLY_ROLE_SET.has(r)),
  );
  const errorMsg = isError
    ? (error instanceof Error ? error.message : 'Failed to load users')
    : data?.error ?? null;

  const filteredUsers = useMemo(() => {
    const needle = search.trim().toUpperCase();
    if (!needle) return users;
    return users.filter((u) =>
      `${displayName(u)} ${u.phone ?? ''} ${u.email}`.toUpperCase().includes(needle),
    );
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); memo recomputes when users/search change
  }, [users, search]);

  return (
    <SettingsSection
      eyebrow="Team"
      title="CCR/SRT"
      description={
        isLoading || errorMsg
          ? 'Mobile-app users with CCR or SRT roles. Read-only — manage them from the Users section.'
          : `Mobile-app users with CCR or SRT roles. Read-only — manage them from the Users section · ${users.length} ${users.length === 1 ? 'user' : 'users'}`
      }
      toolbar={
        users.length > 0 ? (
          <div className="w-full sm:max-w-xs">
            <Input
              inputSize="sm"
              placeholder="Search by name, phone, or email"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search CCR/SRT users"
            />
          </div>
        ) : undefined
      }
    >
      {errorMsg && !isLoading && <ErrorBanner message={errorMsg} onRetry={() => refetch()} />}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div className="hidden md:block" aria-busy="true" aria-label="Loading CCR/SRT users">
            {Array.from({ length: 4 }).map((_, i) => <TableRowSkeleton key={i} cols={5} />)}
          </div>
          <div className="md:hidden" aria-busy="true" aria-label="Loading CCR/SRT users">
            {Array.from({ length: 3 }).map((_, i) => <MobileCardSkeleton key={i} />)}
          </div>
        </div>
      ) : users.length === 0 ? (
        <EmptyState
          title="No CCR/SRT users"
          description="Users with the CCR or SRT role will appear here."
        />
      ) : filteredUsers.length === 0 ? (
        <EmptyState
          title={`No matches for “${search.trim()}”`}
          description="Try a different name, phone, or email."
        />
      ) : (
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
              {filteredUsers.map((u) => (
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
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${u.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                      {u.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="md:hidden divide-y divide-neutral-100">
          {filteredUsers.map((u) => (
            <div key={u.id} className="px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-charcoal text-sm">{displayName(u)}</p>
                  <p className="text-xs text-neutral-500 truncate">{u.email}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${u.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                  {u.status}
                </span>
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
      )}
    </SettingsSection>
  );
}
