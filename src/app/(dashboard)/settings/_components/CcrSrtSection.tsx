'use client';

import { useMemo, useState } from 'react';
import Input from '@/components/ui/Input';
import SettingsSection from '@/components/settings/SettingsSection';

import { useSettingsUsers } from '../_lib/useSettingsUsers';
import { displayName } from './userDisplay.helpers';
import { MOBILE_ONLY_ROLE_SET } from './ccrSrt.helpers';
import { sectionErrorMessage } from './sectionError';
import { ErrorBanner } from './skeletons';
import CcrSrtRoster from './CcrSrtRoster';

const BASE_DESCRIPTION = 'Mobile-app users with CCR or SRT roles. Read-only — manage them from the Users section.';

/** Read-only roster of CCR/SRT (mobile-only) users. Shares the
 *  `settings-users` query cache with UsersSection — no extra endpoint. */
export default function CcrSrtSection() {
  const [search, setSearch] = useState('');
  const { data, isLoading, isError, error, refetch } = useSettingsUsers();

  const users = (data?.data ?? []).filter((u) =>
    u.roles.some((r) => MOBILE_ONLY_ROLE_SET.has(r)),
  );
  const errorMsg = sectionErrorMessage({ isError, error, data }, 'Failed to load users');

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
          ? BASE_DESCRIPTION
          : `${BASE_DESCRIPTION} · ${users.length} ${users.length === 1 ? 'user' : 'users'}`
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

      <CcrSrtRoster
        errorMsg={errorMsg}
        showSkeleton={isLoading && !data}
        users={users}
        filteredUsers={filteredUsers}
        search={search}
      />
    </SettingsSection>
  );
}
