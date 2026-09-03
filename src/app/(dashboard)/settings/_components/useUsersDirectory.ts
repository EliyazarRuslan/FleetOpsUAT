'use client';

import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { humanizeRole, type MeResponse } from '../_lib/types';
import { useSettingsUsers } from '../_lib/useSettingsUsers';
import { displayName, userRoles } from './userDisplay.helpers';
import { sectionErrorMessage } from './sectionError';

export const PAGE_SIZE = 10;

/** Users list data for the Users section: current user id, the shared
 *  `settings-users` query, search filtering, and page slicing. */
export function useUsersDirectory(search: string, page: number) {
  const { data: meData } = useQuery<MeResponse>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Not authenticated');
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });
  const currentUserId = meData?.data?.id;

  const { data, isLoading, isError, error, refetch } = useSettingsUsers();

  const users = useMemo(() => data?.data ?? [], [data]);
  const errorMsg = sectionErrorMessage({ isError, error, data }, 'Failed to load users');
  const showSkeleton = isLoading && !data;

  const filteredUsers = useMemo(() => {
    const needle = search.trim().toUpperCase();
    if (!needle) return users;
    return users.filter((u) => {
      const roleLabels = userRoles(u).map(humanizeRole).join(' ');
      return `${displayName(u)} ${u.email} ${roleLabels}`.toUpperCase().includes(needle);
    });
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); memo recomputes when users/search change
  }, [users, search]);

  const pageCount = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const clampedPage = Math.min(page, pageCount);
  const pagedUsers = useMemo(
    () => filteredUsers.slice((clampedPage - 1) * PAGE_SIZE, clampedPage * PAGE_SIZE),
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified)
    [filteredUsers, clampedPage],
  );

  return {
    currentUserId,
    isLoading,
    errorMsg,
    showSkeleton,
    refetch,
    users,
    filteredUsers,
    pagedUsers,
    pageCount,
    clampedPage,
  };
}

export type UsersDirectory = ReturnType<typeof useUsersDirectory>;
