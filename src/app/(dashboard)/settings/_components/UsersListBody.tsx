'use client';

import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import TablePager from '@/components/ui/TablePager';
import SearchNoMatches from '@/components/ui/SearchNoMatches';

import type { UserRow } from '../_lib/types';
import { TableRowSkeleton, MobileCardSkeleton } from './skeletons';
import UsersList from './UsersList';
import { PAGE_SIZE, type UsersDirectory } from './useUsersDirectory';

interface UsersListBodyProps {
  directory: UsersDirectory;
  search: string;
  onClearSearch: () => void;
  onPage: (page: number) => void;
  onAddUser: () => void;
  onEdit: (u: UserRow) => void;
  onResetPassword: (u: UserRow) => void;
  onChangeStatus: (u: UserRow) => void;
  onMobileSelect: (u: UserRow) => void;
}

/** Users section body: skeleton → empty → no-match → paged list.
 *  Renders nothing while an error banner is showing. */
export default function UsersListBody({
  directory,
  search,
  onClearSearch,
  onPage,
  onAddUser,
  onEdit,
  onResetPassword,
  onChangeStatus,
  onMobileSelect,
}: UsersListBodyProps) {
  const { errorMsg, showSkeleton, users, filteredUsers, pagedUsers, currentUserId, clampedPage, pageCount } = directory;

  if (errorMsg) return null;

  if (showSkeleton) {
    return (
      <div className="card overflow-hidden p-0">
        <div className="hidden md:block" aria-busy="true" aria-label="Loading users">
          {Array.from({ length: 6 }).map((_, i) => <TableRowSkeleton key={i} cols={6} />)}
        </div>
        <div className="md:hidden" aria-busy="true" aria-label="Loading users">
          {Array.from({ length: 5 }).map((_, i) => <MobileCardSkeleton key={i} />)}
        </div>
      </div>
    );
  }

  if (users.length === 0) {
    return (
      <EmptyState
        title="No users yet"
        description="Add your first teammate to get started."
        action={<Button onClick={onAddUser}>+ Add User</Button>}
      />
    );
  }

  if (filteredUsers.length === 0) {
    return (
      <SearchNoMatches
        noun="users"
        query={search}
        onClear={onClearSearch}
        hint="Try a different name, email, or role."
        bare={false}
      />
    );
  }

  return (
    <>
      <UsersList
        users={pagedUsers}
        currentUserId={currentUserId}
        onEdit={onEdit}
        onResetPassword={onResetPassword}
        onChangeStatus={onChangeStatus}
        onMobileSelect={onMobileSelect}
      />
      <TablePager
        page={clampedPage}
        pageCount={pageCount}
        onPage={onPage}
        total={filteredUsers.length}
        pageSize={PAGE_SIZE}
        label={filteredUsers.length === 1 ? 'user' : 'users'}
      />
    </>
  );
}
